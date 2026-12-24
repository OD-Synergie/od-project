import { describe, it, expect, beforeEach, vi } from 'vitest';
import { removeTotp } from './remove-totp';
import type { PrismaLikeClient } from '../two-factor.types';

describe('removeTotp', () => {
  let client: {
    totpCredential: { deleteMany: ReturnType<typeof vi.fn> };
    user: { updateMany: ReturnType<typeof vi.fn> };
  };

  beforeEach(() => {
    client = {
      totpCredential: {
        deleteMany: vi
          .fn()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 0 }),
      },
      user: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
  });

  const run = () => removeTotp(client as unknown as PrismaLikeClient, 'u1');

  it('deletes only the rows of this account, the confirmed one first', async () => {
    await run();

    expect(client.totpCredential.deleteMany).toHaveBeenNthCalledWith(1, {
      where: { userId: 'u1', confirmedAt: { not: null } },
    });
    expect(client.totpCredential.deleteMany).toHaveBeenNthCalledWith(2, {
      where: { userId: 'u1' },
    });
  });

  it('switches only this account back to the email code', async () => {
    await run();

    expect(client.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { twoFactorMethod: 'EMAIL' },
    });
  });

  it('tells that a confirmed app was removed', async () => {
    await expect(run()).resolves.toBe(true);
  });

  it('tells that only a pending enrollment (or nothing) was removed', async () => {
    client.totpCredential.deleteMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(run()).resolves.toBe(false);
  });
});
