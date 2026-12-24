import { Logger } from '@nestjs/common';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createEncryption } from '@od-project/encryption';
import { AuditService, normalizeIp } from './audit.service';
import { AuditAction, type AuditModuleOptions } from './audit.types';

const KEY = 'e102a78ac5887d39569c30527165c65fc1db8348cb12ad8958289cd11377ff87';
const INDEX_KEY =
  '7b1f0c8e2a94d3566e0f1a2b3c4d5e6f8091a2b3c4d5e6f708192a3b4c5d6e7f';

const options = (
  overrides: Partial<AuditModuleOptions['encryption']> = {},
  extra: Partial<AuditModuleOptions> = {},
): AuditModuleOptions => ({
  prismaProvider: class {},
  source: 'web',
  encryption: { key: KEY, indexKey: INDEX_KEY, enabled: true, ...overrides },
  ...extra,
});

describe('normalizeIp', () => {
  it('returns undefined for empty or missing input', () => {
    expect(normalizeIp(undefined)).toBeUndefined();
    expect(normalizeIp('')).toBeUndefined();
    expect(normalizeIp('   ')).toBeUndefined();
  });

  it('trims and lowercases', () => {
    expect(normalizeIp('  2001:DB8::1 ')).toBe('2001:db8::1');
  });

  it('strips the IPv4-mapped IPv6 prefix', () => {
    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp('::FFFF:203.0.113.7')).toBe('203.0.113.7');
  });

  it('keeps plain IPv4 untouched', () => {
    expect(normalizeIp('203.0.113.7')).toBe('203.0.113.7');
  });
});

describe('AuditService', () => {
  let create: ReturnType<typeof vi.fn>;
  let deleteMany: ReturnType<typeof vi.fn>;
  let prisma: {
    auditLog: { create: typeof create; deleteMany: typeof deleteMany };
  };

  const make = (opts: AuditModuleOptions = options()) =>
    new AuditService(prisma as never, opts);
  const verifier = createEncryption({
    key: KEY,
    indexKey: INDEX_KEY,
    enabled: true,
  });

  beforeEach(() => {
    create = vi.fn().mockResolvedValue({});
    deleteMany = vi.fn().mockResolvedValue({ count: 3 });
    prisma = { auditLog: { create, deleteMany } };
  });

  describe('record', () => {
    it('stores action, source and users', async () => {
      await make().record({
        action: AuditAction.ACCOUNT_DELETED,
        actorUserId: 'admin-1',
        targetUserId: 'user-2',
      });
      expect(create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'ACCOUNT_DELETED',
          source: 'web',
          actorUserId: 'admin-1',
          targetUserId: 'user-2',
        }),
      });
    });

    it('uses the configured source', async () => {
      await make(options({}, { source: 'mobile' })).record({
        action: AuditAction.LOGOUT,
      });
      expect(create.mock.calls[0][0].data.source).toBe('mobile');
    });

    it('stores null for missing users, ip and device', async () => {
      await make().record({ action: AuditAction.LOGIN_FAILED });
      expect(create.mock.calls[0][0].data).toEqual({
        action: 'LOGIN_FAILED',
        source: 'web',
        actorUserId: null,
        targetUserId: null,
        ip: null,
        ipHash: null,
        deviceHash: null,
      });
    });

    it('encrypts the IP (never stored in clear) and indexes it', async () => {
      await make().record({
        action: AuditAction.LOGIN_SUCCESS,
        actorUserId: 'u1',
        ip: '203.0.113.7',
      });
      const { ip, ipHash } = create.mock.calls[0][0].data;
      expect(ip).not.toContain('203.0.113.7');
      expect(ip).toMatch(/^v1:/);
      expect(verifier.decrypt(ip)).toBe('203.0.113.7');
      expect(ipHash).toBe(verifier.blindIndex('203.0.113.7', 'ip'));
    });

    it('gives the same index for an IPv4-mapped address', async () => {
      const service = make();
      await service.record({
        action: AuditAction.LOGIN_SUCCESS,
        ip: '::ffff:203.0.113.7',
      });
      await service.record({
        action: AuditAction.LOGIN_SUCCESS,
        ip: '203.0.113.7',
      });
      expect(create.mock.calls[0][0].data.ipHash).toBe(
        create.mock.calls[1][0].data.ipHash,
      );
    });

    it('stores only the blind index of the device id', async () => {
      await make().record({
        action: AuditAction.LOGIN_SUCCESS,
        deviceId: 'device-abc',
      });
      const data = create.mock.calls[0][0].data;
      expect(data.deviceHash).toBe(verifier.blindIndex('device-abc', 'device'));
      expect(JSON.stringify(data)).not.toContain('device-abc');
    });

    it('keeps a real ip index even when encryption is disabled (clear mode)', async () => {
      await make(options({ enabled: false })).record({
        action: AuditAction.LOGIN_SUCCESS,
        ip: '203.0.113.7',
      });
      const { ip, ipHash } = create.mock.calls[0][0].data;
      expect(ip).toBe('203.0.113.7');
      expect(ipHash).toBe(verifier.blindIndex('203.0.113.7', 'ip'));
      expect(ipHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('never throws when the database write fails, and logs it', async () => {
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const failure = new Error('db down');
      create.mockRejectedValue(failure);
      await expect(
        make().record({ action: AuditAction.LOGIN_SUCCESS, actorUserId: 'u1' }),
      ).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalledWith(
        'Failed to write audit log (LOGIN_SUCCESS)',
        failure.stack,
      );
      logged.mockRestore();
    });

    it('handles a non-Error rejection', async () => {
      create.mockRejectedValue('boom');
      await expect(
        make().record({ action: AuditAction.LOGOUT }),
      ).resolves.toBeUndefined();
    });
  });

  describe('purgeExpired', () => {
    const NOW = new Date('2026-10-31T12:00:00Z');

    it('deletes rows older than the default 365-day retention', async () => {
      const count = await make().purgeExpired(NOW);
      expect(count).toBe(3);
      expect(deleteMany).toHaveBeenCalledWith({
        where: { createdAt: { lt: new Date('2025-10-31T12:00:00Z') } },
      });
    });

    it('honours a custom retention', async () => {
      await make(options({}, { retentionDays: 30 })).purgeExpired(NOW);
      expect(deleteMany).toHaveBeenCalledWith({
        where: { createdAt: { lt: new Date('2026-10-01T12:00:00Z') } },
      });
    });

    it('uses the current time by default', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
      try {
        await make().purgeExpired();
        expect(deleteMany.mock.calls[0][0].where.createdAt.lt).toEqual(
          new Date('2025-10-31T12:00:00Z'),
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('lookup helpers', () => {
    it('ipHashFor matches the stored index and normalizes the IP', () => {
      const service = make();
      expect(service.ipHashFor('::ffff:203.0.113.7')).toBe(
        verifier.blindIndex('203.0.113.7', 'ip'),
      );
    });

    it('deviceHashFor matches the stored index', () => {
      expect(make().deviceHashFor('device-abc')).toBe(
        verifier.blindIndex('device-abc', 'device'),
      );
    });
  });
});
