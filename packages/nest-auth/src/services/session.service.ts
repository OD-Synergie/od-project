import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuditAction, AuditService } from '@od-project/nest-audit';
import { logger } from '@od-project/nest-common';
import { TrustedDeviceService } from '@od-project/nest-two-factor';
import { User, UserAdapter, UsersService } from '@od-project/nest-users';
import type { AuditContext, SessionResult } from '../auth.types';
import { tokenLifetimes } from '../config/token-lifetimes';
import type { JwtPayload, TokenService } from '../ports/token-service.port';
import {
  RefreshTokenService,
  type StoredRefreshToken,
} from './refresh-token.service';

/**
 * Délai pendant lequel un refresh token tout juste remplacé reste accepté.
 * Deux onglets qui se rafraîchissent ensemble, ou une réponse perdue en route,
 * font présenter deux fois le même jeton : sans ce délai, cela passerait pour
 * un vol et déconnecterait le titulaire partout.
 */
export const REFRESH_REUSE_GRACE_MS = 30 * 1000;

/**
 * Sessions : ouverture, renouvellement, vérification et fermeture.
 *
 * Une session tient à deux choses : `User.tokenVersion`, copiée dans chaque
 * jeton, et la ligne du refresh token en base. Tout ce qui ferme les sessions
 * passe par `closeAll`.
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly usersService: UsersService,
    @Inject('TokenService') private readonly tokenService: TokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly trustedDevices: TrustedDeviceService,
    private readonly audit: AuditService,
  ) {}

  async open(user: User): Promise<SessionResult> {
    const { accessToken, refreshToken } = await this.issueTokens(user);
    return {
      kind: 'session',
      user: UserAdapter.toPublic(user),
      token: accessToken,
      refreshToken,
    };
  }

  /** Ferme toutes les sessions du compte : access et refresh tokens. */
  async closeAll(userId: string): Promise<void> {
    await this.usersService.incrementTokenVersion(userId);
    await this.refreshTokens.revokeAllByUserId(userId);
  }

  /** Le compte d'un access token valable ; `UnauthorizedException` sinon. */
  async verifyAccessToken(token: string): Promise<User> {
    const payload = await this.verifySignature(
      () => this.tokenService.verify(token),
      'Invalid or expired token',
    );
    return this.findSessionUser(payload);
  }

  /**
   * Rotation : le refresh token est révoqué et remplacé.
   *
   * `isBlocked` n'arrête pas une session déjà ouverte : ce blocage freine les
   * essais de mot de passe (n'importe qui peut le déclencher avec quelques
   * mauvais mots de passe), ce n'est pas une sanction. Le vérifier ici
   * permettrait à un inconnu de déconnecter le titulaire à volonté.
   */
  async refresh(
    currentRefreshToken: string,
    context?: AuditContext,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const payload = await this.verifySignature(
      () => this.tokenService.verifyRefreshToken(currentRefreshToken),
      'Invalid refresh token',
    );
    const tokenHash = this.tokenService.hashToken(currentRefreshToken);
    const stored = await this.findUnexpired(tokenHash);
    // Avant la détection de réutilisation : un jeton d'une session fermée
    // (déconnexion, mot de passe changé) est refusé, sans crier au vol.
    const user = await this.findSessionUser(payload);

    if (!(await this.rotate(tokenHash, stored))) {
      await this.handleReuse(user.id, context);
    }
    return this.issueTokens(user);
  }

  private async issueTokens(
    user: User,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const payload: JwtPayload = {
      sub: user.id,
      tokenVersion: user.tokenVersion,
    };
    const expiresAt = new Date(Date.now() + tokenLifetimes().refreshMs);
    const accessToken = await this.tokenService.sign(payload);
    const refreshToken = await this.tokenService.signRefreshToken(payload);
    await this.refreshTokens.create(
      user.id,
      this.tokenService.hashToken(refreshToken),
      expiresAt,
    );
    return { accessToken, refreshToken };
  }

  private async verifySignature(
    verify: () => Promise<JwtPayload>,
    refusal: string,
  ): Promise<JwtPayload> {
    try {
      return await verify();
    } catch {
      throw new UnauthorizedException(refusal);
    }
  }

  /** Le compte du jeton, si ses sessions n'ont pas été fermées depuis. */
  private async findSessionUser(payload: JwtPayload): Promise<User> {
    const user = await this.usersService.findUserById(payload.sub);
    if (!user) throw new UnauthorizedException('User not found');
    if (payload.tokenVersion !== user.tokenVersion) {
      throw new UnauthorizedException('Session revoked');
    }
    return user;
  }

  private async findUnexpired(tokenHash: string): Promise<StoredRefreshToken> {
    const stored = await this.refreshTokens.findByTokenHash(tokenHash);
    if (!stored) throw new UnauthorizedException('Invalid refresh token');
    if (stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }
    return stored;
  }

  /**
   * Révoque le jeton présenté. `false` s'il l'était déjà depuis plus de
   * `REFRESH_REUSE_GRACE_MS` : réutilisation, donc vol probable. Révoqué entre
   * la lecture et l'écriture, il vient de l'être par une requête simultanée.
   */
  private async rotate(
    tokenHash: string,
    stored: StoredRefreshToken,
  ): Promise<boolean> {
    if (!stored.revokedAt) {
      await this.refreshTokens.revokeIfActive(tokenHash);
      return true;
    }
    return Date.now() - stored.revokedAt.getTime() <= REFRESH_REUSE_GRACE_MS;
  }

  /**
   * Un refresh token remplacé depuis longtemps est rejoué : le titulaire et un
   * voleur l'ont tous deux eu. Toutes les sessions sont fermées (OWASP) et plus
   * aucun appareil n'est dispensé du second facteur.
   */
  private async handleReuse(
    userId: string,
    context?: AuditContext,
  ): Promise<never> {
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.warn('Refresh token reuse detected, closing all sessions', {
      userId,
    });
    await this.closeAll(userId);
    await this.trustedDevices.revokeAll(userId);
    await this.audit.record({
      action: AuditAction.REFRESH_TOKEN_REUSE,
      actorUserId: userId,
      ...context,
    });
    throw new UnauthorizedException('Refresh token revoked');
  }
}
