import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { tokenLifetimes } from '../config/token-lifetimes';
import type { JwtPayload, TokenService } from '../ports/token-service.port';

const ALGORITHM = 'HS256';
/** Même durée que le code du second facteur envoyé par mail. */
const TWO_FACTOR_CHALLENGE_MS = 5 * 60 * 1000;

type TokenType = 'access' | 'refresh' | 'two-factor-challenge';
const TOKEN_LABELS: Record<TokenType, string> = {
  access: 'an access',
  refresh: 'a refresh',
  'two-factor-challenge': 'a two-factor challenge',
};

/** Jetons signés HS256 avec `JWT_SECRET` ; le claim `type` sépare les usages. */
@Injectable()
export class JwtTokenService implements TokenService {
  private readonly key: Uint8Array;
  private readonly lifetimes = tokenLifetimes();

  constructor() {
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
    this.key = new TextEncoder().encode(process.env.JWT_SECRET);
  }

  sign(payload: JwtPayload): Promise<string> {
    return this.signAs('access', payload, this.lifetimes.accessMs);
  }

  verify(token: string): Promise<JwtPayload> {
    return this.verifyAs('access', token);
  }

  signRefreshToken(payload: JwtPayload): Promise<string> {
    return this.signAs('refresh', payload, this.lifetimes.refreshMs);
  }

  verifyRefreshToken(token: string): Promise<JwtPayload> {
    return this.verifyAs('refresh', token);
  }

  signTwoFactorChallenge(payload: JwtPayload): Promise<string> {
    return this.signAs(
      'two-factor-challenge',
      payload,
      TWO_FACTOR_CHALLENGE_MS,
    );
  }

  verifyTwoFactorChallenge(token: string): Promise<JwtPayload> {
    return this.verifyAs('two-factor-challenge', token);
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** `jti` aléatoire : deux jetons émis dans la même seconde restent distincts. */
  private signAs(
    type: TokenType,
    payload: JwtPayload,
    lifetimeMs: number,
  ): Promise<string> {
    return new SignJWT({ ...payload, type, jti: randomUUID() })
      .setProtectedHeader({ alg: ALGORITHM })
      .setExpirationTime(new Date(Date.now() + lifetimeMs))
      .sign(this.key);
  }

  private async verifyAs(type: TokenType, token: string): Promise<JwtPayload> {
    const { payload } = await jwtVerify(token, this.key, {
      algorithms: [ALGORITHM],
    });
    if (payload.type !== type) {
      throw new Error(`Invalid token: not ${TOKEN_LABELS[type]} token`);
    }
    if (!payload.sub) {
      throw new Error('Invalid token: missing or invalid sub claim');
    }
    if (typeof payload.tokenVersion !== 'number') {
      throw new Error('Invalid token: missing or invalid tokenVersion claim');
    }
    return payload as JwtPayload;
  }
}
