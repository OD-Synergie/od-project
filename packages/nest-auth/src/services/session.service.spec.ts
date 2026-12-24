import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { AuditAction, type AuditService } from '@od-project/nest-audit';
import type { TrustedDeviceService } from '@od-project/nest-two-factor';
import { Role, type User, type UsersService } from '@od-project/nest-users';
import type { TokenService } from '../ports/token-service.port';
import type {
  RefreshTokenService,
  StoredRefreshToken,
} from './refresh-token.service';
import { REFRESH_REUSE_GRACE_MS, SessionService } from './session.service';

const NOW = new Date('2026-03-25T12:00:00.000Z');

const user: User = {
  id: 'user-1',
  firstName: 'John',
  lastName: 'Doe',
  email: 'john@example.com',
  role: Role.USER,
  isBlocked: false,
  tokenVersion: 3,
  twoFactorEnabled: false,
  twoFactorMethod: 'EMAIL',
  isSuperAdmin: false,
};

describe('SessionService', () => {
  const users = { findUserById: vi.fn(), incrementTokenVersion: vi.fn() };
  const tokens = {
    sign: vi.fn(),
    verify: vi.fn(),
    signRefreshToken: vi.fn(),
    verifyRefreshToken: vi.fn(),
    hashToken: vi.fn((token: string) => `hash(${token})`),
  };
  const refreshTokens = {
    create: vi.fn(),
    findByTokenHash: vi.fn(),
    revokeIfActive: vi.fn(),
    revokeAllByUserId: vi.fn(),
  };
  const trustedDevices = { revokeAll: vi.fn() };
  const audit = { record: vi.fn() };
  let service: SessionService;

  const stored = (over: Partial<StoredRefreshToken> = {}) => ({
    id: 'rt-1',
    userId: 'user-1',
    expiresAt: new Date(NOW.getTime() + 60_000),
    revokedAt: null,
    ...over,
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    users.findUserById.mockResolvedValue(user);
    tokens.sign.mockResolvedValue('new-access');
    tokens.signRefreshToken.mockResolvedValue('new-refresh');
    tokens.verify.mockResolvedValue({ sub: 'user-1', tokenVersion: 3 });
    tokens.verifyRefreshToken.mockResolvedValue({
      sub: 'user-1',
      tokenVersion: 3,
    });
    refreshTokens.findByTokenHash.mockResolvedValue(stored());
    refreshTokens.revokeIfActive.mockResolvedValue(true);
    service = new SessionService(
      users as unknown as UsersService,
      tokens as unknown as TokenService,
      refreshTokens as unknown as RefreshTokenService,
      trustedDevices as unknown as TrustedDeviceService,
      audit as unknown as AuditService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const expectNoTheftAlert = () => {
    expect(refreshTokens.revokeAllByUserId).not.toHaveBeenCalled();
    expect(users.incrementTokenVersion).not.toHaveBeenCalled();
    expect(trustedDevices.revokeAll).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  };

  describe('open', () => {
    it('signs both tokens without any personal data and stores only the hash', async () => {
      const session = await service.open(user);

      expect(session).toEqual({
        kind: 'session',
        user: {
          id: 'user-1',
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          role: Role.USER,
        },
        token: 'new-access',
        refreshToken: 'new-refresh',
      });
      const payload = { sub: 'user-1', tokenVersion: 3 };
      expect(tokens.sign).toHaveBeenCalledWith(payload);
      expect(tokens.signRefreshToken).toHaveBeenCalledWith(payload);
      // Exactement 7 × 24 h, bien que la semaine traverse un changement d'heure.
      expect(refreshTokens.create).toHaveBeenCalledWith(
        'user-1',
        'hash(new-refresh)',
        new Date('2026-04-01T12:00:00.000Z'),
      );
    });

    it('stores the lifetime set by REFRESH_TOKEN_EXPIRATION', async () => {
      vi.stubEnv('REFRESH_TOKEN_EXPIRATION', '1h');

      await service.open(user);

      expect(refreshTokens.create).toHaveBeenCalledWith(
        'user-1',
        'hash(new-refresh)',
        new Date('2026-03-25T13:00:00.000Z'),
      );
    });
  });

  it('closeAll invalidates access tokens, then refresh tokens', async () => {
    await service.closeAll('user-1');

    expect(users.incrementTokenVersion).toHaveBeenCalledWith('user-1');
    expect(refreshTokens.revokeAllByUserId).toHaveBeenCalledWith('user-1');
  });

  describe('verifyAccessToken', () => {
    it('returns the account of a valid token', async () => {
      await expect(service.verifyAccessToken('t')).resolves.toBe(user);
    });

    it('refuses an invalid signature with a 401', async () => {
      tokens.verify.mockRejectedValue(new Error('bad signature'));
      await expect(service.verifyAccessToken('t')).rejects.toThrow(
        new UnauthorizedException('Invalid or expired token'),
      );
    });

    it('refuses a deleted account and a closed session', async () => {
      users.findUserById.mockResolvedValueOnce(null);
      await expect(service.verifyAccessToken('t')).rejects.toThrow(
        new UnauthorizedException('User not found'),
      );
      users.findUserById.mockResolvedValueOnce({ ...user, tokenVersion: 4 });
      await expect(service.verifyAccessToken('t')).rejects.toThrow(
        new UnauthorizedException('Session revoked'),
      );
    });

    it('lets a database outage through: it is not an expired session', async () => {
      const outage = new Error('database unreachable');
      users.findUserById.mockRejectedValue(outage);
      await expect(service.verifyAccessToken('t')).rejects.toBe(outage);
    });
  });

  describe('refresh', () => {
    const context = { ip: '203.0.113.7', deviceId: 'dev-1' };

    it('revokes the token and returns a new pair', async () => {
      await expect(service.refresh('old')).resolves.toEqual({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });
      expect(refreshTokens.findByTokenHash).toHaveBeenCalledWith('hash(old)');
      expect(refreshTokens.revokeIfActive).toHaveBeenCalledWith('hash(old)');
      expect(refreshTokens.create).toHaveBeenCalledTimes(1);
      expectNoTheftAlert();
    });

    it('keeps the session of a blocked account (anyone can trigger the block)', async () => {
      users.findUserById.mockResolvedValue({ ...user, isBlocked: true });
      await expect(service.refresh('old')).resolves.toBeDefined();
    });

    it('accepts a token rotated by a concurrent request, without closing the session', async () => {
      refreshTokens.revokeIfActive.mockResolvedValue(false);

      await expect(service.refresh('old', context)).resolves.toEqual({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });
      expectNoTheftAlert();
    });

    it('accepts a token rotated just before, up to the end of the grace period', async () => {
      refreshTokens.findByTokenHash.mockResolvedValue(
        stored({ revokedAt: new Date(NOW.getTime() - REFRESH_REUSE_GRACE_MS) }),
      );

      await expect(service.refresh('old', context)).resolves.toBeDefined();
      expectNoTheftAlert();
    });

    it('treats a token rotated long ago as stolen: everything is closed and recorded', async () => {
      refreshTokens.findByTokenHash.mockResolvedValue(
        stored({
          revokedAt: new Date(NOW.getTime() - REFRESH_REUSE_GRACE_MS - 1),
        }),
      );

      await expect(service.refresh('old', context)).rejects.toThrow(
        new UnauthorizedException('Refresh token revoked'),
      );
      expect(refreshTokens.revokeAllByUserId).toHaveBeenCalledWith('user-1');
      expect(users.incrementTokenVersion).toHaveBeenCalledWith('user-1');
      expect(trustedDevices.revokeAll).toHaveBeenCalledWith('user-1');
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.REFRESH_TOKEN_REUSE,
        actorUserId: 'user-1',
        ...context,
      });
      expect(refreshTokens.create).not.toHaveBeenCalled();
    });

    it.each([NOW, new Date('2026-03-01T00:00:00.000Z')])(
      'refuses the token of a closed session (revoked at %s), without crying theft',
      async (revokedAt) => {
        users.findUserById.mockResolvedValue({ ...user, tokenVersion: 4 });
        refreshTokens.findByTokenHash.mockResolvedValue(stored({ revokedAt }));

        await expect(service.refresh('old', context)).rejects.toThrow(
          new UnauthorizedException('Session revoked'),
        );
        expect(refreshTokens.create).not.toHaveBeenCalled();
        expectNoTheftAlert();
      },
    );

    it('refuses an invalid signature, an unknown token and a deleted account', async () => {
      tokens.verifyRefreshToken.mockRejectedValueOnce(new Error('bad'));
      await expect(service.refresh('old')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );
      refreshTokens.findByTokenHash.mockResolvedValueOnce(null);
      await expect(service.refresh('old')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );
      users.findUserById.mockResolvedValueOnce(null);
      await expect(service.refresh('old')).rejects.toThrow(
        new UnauthorizedException('User not found'),
      );
      expect(refreshTokens.revokeIfActive).not.toHaveBeenCalled();
      expectNoTheftAlert();
    });

    it('refuses an expired token, but not at its exact expiry instant', async () => {
      refreshTokens.findByTokenHash.mockResolvedValueOnce(
        stored({ expiresAt: new Date(NOW.getTime() - 1) }),
      );
      await expect(service.refresh('old')).rejects.toThrow(
        new UnauthorizedException('Refresh token expired'),
      );
      refreshTokens.findByTokenHash.mockResolvedValueOnce(
        stored({ expiresAt: NOW }),
      );
      await expect(service.refresh('old')).resolves.toBeDefined();
    });
  });
});
