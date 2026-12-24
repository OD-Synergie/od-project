import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RefreshTokenService } from './refresh-token.service';
import type { PrismaClient } from '@od-project/db-schema';

describe('RefreshTokenService', () => {
  let service: RefreshTokenService;
  let prisma: PrismaClient;
  let refreshToken: {
    create: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    refreshToken = {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    };
    prisma = { refreshToken } as unknown as PrismaClient;
    service = new RefreshTokenService(prisma);
  });

  it('create persists the token row', async () => {
    const expiresAt = new Date('2030-01-01');
    await service.create('user-1', 'hash-1', expiresAt);
    expect(refreshToken.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', tokenHash: 'hash-1', expiresAt },
    });
  });

  it('findByTokenHash looks up by hash with the right projection', async () => {
    refreshToken.findUnique.mockResolvedValue({ id: 't1' });
    const result = await service.findByTokenHash('hash-1');
    expect(refreshToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: 'hash-1' },
      select: { id: true, userId: true, expiresAt: true, revokedAt: true },
    });
    expect(result).toEqual({ id: 't1' });
  });

  it.each([
    [1, true],
    [0, false],
  ])(
    'revokeIfActive revokes only a still-active token (%i row -> %s)',
    async (count, revoked) => {
      refreshToken.updateMany.mockResolvedValue({ count });
      await expect(service.revokeIfActive('hash-1')).resolves.toBe(revoked);
      expect(refreshToken.updateMany).toHaveBeenCalledWith({
        where: { tokenHash: 'hash-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    },
  );

  it('revokeAllByUserId revokes every active token of a user', async () => {
    await service.revokeAllByUserId('user-1');
    expect(refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
