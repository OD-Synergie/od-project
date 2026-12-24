import { createHash } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PrismaClient } from '@od-project/db-schema';
import { TrustedDeviceService } from './trusted-device.service';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

describe('TrustedDeviceService', () => {
  let model: {
    create: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
  };
  let prisma: {
    trustedDevice: typeof model;
    $transaction: ReturnType<typeof vi.fn>;
  };
  let service: TrustedDeviceService;
  const NOW = new Date('2026-12-16T10:00:00.000Z');
  const HOUR = 60 * 60 * 1000;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    model = {
      create: vi.fn((args: unknown) => ({ op: 'create', args })),
      findUnique: vi.fn(),
      deleteMany: vi.fn((args: unknown) => ({ op: 'deleteMany', args })),
    };
    prisma = {
      trustedDevice: model,
      $transaction: vi.fn().mockResolvedValue([]),
    };
    service = new TrustedDeviceService(prisma as unknown as PrismaClient, {
      trustHours: 18,
      adminTrustHours: 9,
      totpIssuer: 'OD Project',
      encryption: { key: '', enabled: false },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const user = { id: 'u1', role: 'USER' };
  const admin = { id: 'u1', role: 'ADMIN' };

  it("trusts a user's device for exactly 18 hours, storing only the hash of a 256-bit token", async () => {
    const { token, ttlMs } = await service.trust(user);

    expect(ttlMs).toBe(18 * HOUR);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(model.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        tokenHash: sha256(token),
        expiresAt: new Date(NOW.getTime() + 18 * HOUR),
      },
    });
    expect(model.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1', expiresAt: { lt: NOW } },
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("trusts an administrator's device for 9 hours only", async () => {
    const { ttlMs } = await service.trust(admin);

    expect(ttlMs).toBe(9 * HOUR);
    expect(model.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          expiresAt: new Date(NOW.getTime() + 9 * HOUR),
        }),
      }),
    );
  });

  it('issues a different token each time', async () => {
    const a = await service.trust(user);
    const b = await service.trust(user);
    expect(a.token).not.toBe(b.token);
  });

  it('uses the configured durations', async () => {
    service = new TrustedDeviceService(prisma as unknown as PrismaClient, {
      trustHours: 2,
      adminTrustHours: 1,
      totpIssuer: 'OD Project',
      encryption: { key: '', enabled: false },
    });
    expect(service.ttlMsFor('USER')).toBe(2 * HOUR);
    expect(service.ttlMsFor('ADMIN')).toBe(1 * HOUR);
    await service.trust(user);

    expect(model.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          expiresAt: new Date(NOW.getTime() + 2 * HOUR),
        }),
      }),
    );
  });

  describe('isTrusted', () => {
    it('is false without a token, without querying', async () => {
      await expect(service.isTrusted('u1', undefined)).resolves.toBe(false);
      await expect(service.isTrusted('u1', '')).resolves.toBe(false);
      expect(model.findUnique).not.toHaveBeenCalled();
    });

    it('looks the token up by its hash', async () => {
      model.findUnique.mockResolvedValue(null);
      await expect(service.isTrusted('u1', 'tok')).resolves.toBe(false);

      expect(model.findUnique).toHaveBeenCalledWith({
        where: { tokenHash: sha256('tok') },
        select: { userId: true, expiresAt: true },
      });
    });

    it('is true until the expiry, false from it on', async () => {
      model.findUnique.mockResolvedValue({
        userId: 'u1',
        expiresAt: new Date(NOW.getTime() + 1),
      });
      await expect(service.isTrusted('u1', 'tok')).resolves.toBe(true);

      model.findUnique.mockResolvedValue({ userId: 'u1', expiresAt: NOW });
      await expect(service.isTrusted('u1', 'tok')).resolves.toBe(false);
    });

    it("is false for another account's device", async () => {
      model.findUnique.mockResolvedValue({
        userId: 'other',
        expiresAt: new Date(NOW.getTime() + HOUR),
      });
      await expect(service.isTrusted('u1', 'tok')).resolves.toBe(false);
    });
  });

  it('revokes every device of the account, in the given transaction', async () => {
    const tx = { trustedDevice: { deleteMany: vi.fn() } };
    await service.revokeAll('u1', tx as never);
    expect(tx.trustedDevice.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
    });

    await service.revokeAll('u1');
    expect(model.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });
});
