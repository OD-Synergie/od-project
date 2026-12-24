import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, decodeJwt } from 'jose';
import { JwtTokenService } from './jwt-token.service';

const SECRET = 'a-test-secret-of-at-least-32-characters';

describe('JwtTokenService', () => {
  const payload = { sub: 'user-1', tokenVersion: 0 };
  let service: JwtTokenService;

  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', SECRET);
    vi.stubEnv('ACCESS_TOKEN_EXPIRATION', undefined);
    vi.stubEnv('REFRESH_TOKEN_EXPIRATION', undefined);
    service = new JwtTokenService();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const kinds = [
    {
      kind: 'an access',
      sign: () => service.sign(payload),
      verify: (token: string) => service.verify(token),
      lifetimeS: 15 * 60,
    },
    {
      kind: 'a refresh',
      sign: () => service.signRefreshToken(payload),
      verify: (token: string) => service.verifyRefreshToken(token),
      lifetimeS: 7 * 24 * 60 * 60,
    },
    {
      kind: 'a two-factor challenge',
      sign: () => service.signTwoFactorChallenge(payload),
      verify: (token: string) => service.verifyTwoFactorChallenge(token),
      lifetimeS: 5 * 60,
    },
  ];

  it.each(kinds)('round-trips $kind token', async ({ sign, verify }) => {
    await expect(verify(await sign())).resolves.toMatchObject(payload);
  });

  it.each(kinds)(
    'accepts $kind token only for its own use',
    async ({ kind, sign, verify }) => {
      const token = await sign();
      for (const other of kinds.filter((k) => k.verify !== verify)) {
        await expect(other.verify(token)).rejects.toThrow(
          `not ${other.kind} token`,
        );
      }
      expect(kind).toBeDefined();
    },
  );

  it.each(kinds)(
    'expires $kind token at the end of its lifetime',
    async ({ sign, verify, lifetimeS }) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const start = Date.parse('2026-12-16T10:00:00Z');
      vi.setSystemTime(start);
      const token = await sign();
      vi.setSystemTime(start + (lifetimeS - 1) * 1000);
      await expect(verify(token)).resolves.toBeDefined();
      vi.setSystemTime(start + (lifetimeS + 1) * 1000);
      await expect(verify(token)).rejects.toThrow();
    },
  );

  it('follows the configured lifetimes', async () => {
    vi.stubEnv('ACCESS_TOKEN_EXPIRATION', '1h');
    vi.stubEnv('REFRESH_TOKEN_EXPIRATION', '30d');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(0);
    const custom = new JwtTokenService();

    expect(decodeJwt(await custom.sign(payload)).exp).toBe(3600);
    expect(decodeJwt(await custom.signRefreshToken(payload)).exp).toBe(
      30 * 24 * 3600,
    );
  });

  it('never produces the same token twice', async () => {
    expect(await service.signRefreshToken(payload)).not.toBe(
      await service.signRefreshToken(payload),
    );
  });

  describe('claims', () => {
    const forge = (claims: Record<string, unknown>) =>
      new SignJWT({ type: 'access', ...claims })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('1m')
        .sign(new TextEncoder().encode(SECRET));

    it.each([{ tokenVersion: 0 }, { sub: '', tokenVersion: 0 }])(
      'refuses a token without a subject: %j',
      async (claims) => {
        await expect(service.verify(await forge(claims))).rejects.toThrow(
          'missing or invalid sub claim',
        );
      },
    );

    it.each([{ sub: 'user-1' }, { sub: 'user-1', tokenVersion: '0' }])(
      'refuses a token without a session version: %j',
      async (claims) => {
        await expect(service.verify(await forge(claims))).rejects.toThrow(
          'missing or invalid tokenVersion claim',
        );
      },
    );

    it('refuses another signature algorithm', async () => {
      const token = await new SignJWT({ type: 'access', ...payload })
        .setProtectedHeader({ alg: 'HS384' })
        .setExpirationTime('1m')
        .sign(new TextEncoder().encode(SECRET.repeat(2)));
      await expect(service.verify(token)).rejects.toThrow(/alg/);
    });
  });

  it('hashes a token as a deterministic sha256 hex digest', () => {
    expect(service.hashToken('a')).toBe(
      'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb',
    );
  });

  it('refuses to start without JWT_SECRET', () => {
    vi.stubEnv('JWT_SECRET', '');
    expect(() => new JwtTokenService()).toThrow('JWT_SECRET is required');
  });
});
