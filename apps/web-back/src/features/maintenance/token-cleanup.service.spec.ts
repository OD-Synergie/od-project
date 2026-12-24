import { describe, it, expect, vi, beforeEach } from 'vitest';
import { logger } from '@od-project/nest-common';
import type { PrismaService } from '@db-prisma/prisma.service';
import {
  TOKEN_RETENTION_MS,
  TokenCleanupService,
} from './token-cleanup.service';

const TABLES = [
  'emailVerificationCode',
  'passwordResetCode',
  'loginRecoveryCode',
  'twoFactorCode',
  'passwordResetToken',
  'trustedDevice',
  'refreshToken',
] as const;

describe('TokenCleanupService', () => {
  const now = new Date('2026-12-19T04:00:00.000Z');
  const dayAgo = new Date(now.getTime() - TOKEN_RETENTION_MS);
  let prisma: Record<
    (typeof TABLES)[number],
    { deleteMany: ReturnType<typeof vi.fn> }
  >;
  let service: TokenCleanupService;

  beforeEach(() => {
    vi.restoreAllMocks();
    prisma = Object.fromEntries(
      TABLES.map((t, i) => [
        t,
        { deleteMany: vi.fn().mockResolvedValue({ count: i + 1 }) },
      ]),
    ) as typeof prisma;
    service = new TokenCleanupService(prisma as unknown as PrismaService);
  });

  it('keeps 24 hours of codes and links, the window of the daily quotas', () => {
    expect(TOKEN_RETENTION_MS).toBe(24 * 60 * 60 * 1000);
  });

  it('deletes codes and reset links created more than 24 hours ago', async () => {
    await service.purge(now);

    for (const table of [
      'emailVerificationCode',
      'passwordResetCode',
      'loginRecoveryCode',
      'twoFactorCode',
      'passwordResetToken',
    ] as const) {
      expect(prisma[table].deleteMany).toHaveBeenCalledWith({
        where: { createdAt: { lt: dayAgo } },
      });
    }
  });

  it('deletes only expired trusted devices and refresh tokens, revoked ones still valid stay', async () => {
    await service.purge(now);

    expect(prisma.trustedDevice.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: now } },
    });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: now } },
    });
  });

  it('reports how many rows each table lost', async () => {
    await expect(service.purge(now)).resolves.toEqual({
      emailVerificationCodes: 1,
      resetCodes: 2,
      recoveryCodes: 3,
      twoFactorCodes: 4,
      resetLinks: 5,
      trustedDevices: 6,
      sessions: 7,
    });
  });

  it('logs the counts of the scheduled purge through the real logger', async () => {
    // Appels réels : le logger refuse les clés sensibles, ces noms doivent passer.
    const info = vi.spyOn(logger, 'info');
    const error = vi.spyOn(logger, 'error');

    await service.scheduledPurge();

    expect(info).toHaveBeenCalledWith(
      'Expired codes and tokens purged',
      expect.objectContaining({ resetLinks: 5, sessions: 7 }),
    );
    expect(info).toHaveReturned();
    expect(error).not.toHaveBeenCalled();
  });

  it('never throws from the scheduled purge: a failure is logged', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    prisma.refreshToken.deleteMany.mockRejectedValue(new Error('db down'));

    await expect(service.scheduledPurge()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      'Purge of expired codes and tokens failed',
      { error: 'db down' },
    );
  });
});
