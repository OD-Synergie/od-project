import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@od-project/db-schema';
import { PasswordResetTokenService } from './password-reset-token.service';

const TTL_MS = 60 * 60 * 1000;

/**
 * Prisma est mocké : on vérifie les arguments passés au client (pas de DB en TU).
 * On asserte le routage tx/prisma et la forme des `data`.
 */
function makePrismaMock() {
  return {
    passwordResetToken: {
      create: vi.fn().mockResolvedValue(undefined),
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue(undefined),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      count: vi.fn().mockResolvedValue(0),
    },
  };
}

describe('PasswordResetTokenService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: PasswordResetTokenService;

  beforeEach(() => {
    prisma = makePrismaMock();
    service = new PasswordResetTokenService(prisma as unknown as PrismaClient);
  });

  describe('hasUsableToken', () => {
    it('counts the links neither used nor expired', async () => {
      prisma.passwordResetToken.count.mockResolvedValue(1);

      await expect(service.hasUsableToken('u1')).resolves.toBe(true);
      expect(prisma.passwordResetToken.count).toHaveBeenCalledWith({
        where: {
          userId: 'u1',
          usedAt: null,
          expiresAt: { gt: expect.any(Date) },
        },
      });
    });

    it('is false without such a link, and uses the given transaction', async () => {
      const tx = makePrismaMock();

      await expect(service.hasUsableToken('u1', tx as never)).resolves.toBe(
        false,
      );
      expect(tx.passwordResetToken.count).toHaveBeenCalled();
      expect(prisma.passwordResetToken.count).not.toHaveBeenCalled();
    });
  });

  describe('generateToken', () => {
    it('returns a 64-char hex token', () => {
      const { token } = service.generateToken();
      expect(token).toMatch(/^[a-f0-9]{64}$/);
    });

    it('returns the SHA-256 hash of the token', () => {
      const { token, tokenHash } = service.generateToken();
      const expected = createHash('sha256').update(token).digest('hex');
      expect(tokenHash).toBe(expected);
    });

    it('returns a different token on each call', () => {
      expect(service.generateToken().token).not.toBe(
        service.generateToken().token,
      );
    });
  });

  describe('hash', () => {
    it('is deterministic and matches a manual SHA-256', () => {
      expect(service.hash('abc')).toBe(service.hash('abc'));
      expect(service.hash('abc')).toBe(
        createHash('sha256').update('abc').digest('hex'),
      );
    });
  });

  describe('create', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    });
    afterEach(() => vi.useRealTimers());

    it('persists userId, tokenHash and a 1h expiry via the default client', async () => {
      await service.create('user-1', 'hash-1');

      expect(prisma.passwordResetToken.create).toHaveBeenCalledTimes(1);
      const arg = prisma.passwordResetToken.create.mock.calls[0]![0];
      expect(arg.data.userId).toBe('user-1');
      expect(arg.data.tokenHash).toBe('hash-1');
      expect(arg.data.expiresAt).toEqual(new Date(Date.now() + TTL_MS));
    });

    it('uses the provided transaction client when given', async () => {
      const tx = makePrismaMock();
      await service.create('user-1', 'hash-1', tx as never);

      expect(tx.passwordResetToken.create).toHaveBeenCalledTimes(1);
      expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
    });
  });

  describe('findByHash', () => {
    it('looks up by tokenHash and selects the expected fields', async () => {
      const stored = {
        id: 't1',
        userId: 'u1',
        expiresAt: new Date(),
        usedAt: null,
      };
      prisma.passwordResetToken.findUnique.mockResolvedValue(stored);

      const result = await service.findByHash('hash-1');

      expect(result).toBe(stored);
      const arg = prisma.passwordResetToken.findUnique.mock.calls[0]![0];
      expect(arg.where).toEqual({ tokenHash: 'hash-1' });
      expect(arg.select).toEqual({
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
      });
    });
  });

  describe('markUsed', () => {
    it.each([
      [1, true],
      [0, false],
    ])(
      'consumes the token only if still unused (%i row -> %s)',
      async (count, ok) => {
        prisma.passwordResetToken.updateMany.mockResolvedValue({ count });

        await expect(service.markUsed('t1')).resolves.toBe(ok);
        const arg = prisma.passwordResetToken.updateMany.mock.calls[0]![0];
        expect(arg.where).toEqual({ id: 't1', usedAt: null });
        expect(arg.data.usedAt).toBeInstanceOf(Date);
      },
    );

    it('uses the provided transaction client when given', async () => {
      const tx = makePrismaMock();
      await service.markUsed('t1', tx as never);

      expect(tx.passwordResetToken.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.passwordResetToken.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('invalidateAllForUser', () => {
    it('marks every unused token of the user as used', async () => {
      await service.invalidateAllForUser('user-1');

      const arg = prisma.passwordResetToken.updateMany.mock.calls[0]![0];
      expect(arg.where).toEqual({ userId: 'user-1', usedAt: null });
      expect(arg.data.usedAt).toBeInstanceOf(Date);
    });

    it('uses the provided transaction client when given', async () => {
      const tx = makePrismaMock();
      await service.invalidateAllForUser('user-1', tx as never);

      expect(tx.passwordResetToken.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.passwordResetToken.updateMany).not.toHaveBeenCalled();
    });
  });
});
