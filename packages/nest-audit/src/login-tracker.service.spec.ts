import { Logger } from '@nestjs/common';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuditService } from './audit.service';
import { LoginTracker, type LoginTrackingArgs } from './login-tracker.service';
import { AuditAction, type AuditModuleOptions } from './audit.types';

const KEY = 'e102a78ac5887d39569c30527165c65fc1db8348cb12ad8958289cd11377ff87';
const INDEX_KEY =
  '7b1f0c8e2a94d3566e0f1a2b3c4d5e6f8091a2b3c4d5e6f708192a3b4c5d6e7f';

const options: AuditModuleOptions = {
  prismaProvider: class {},
  source: 'web',
  encryption: { key: KEY, indexKey: INDEX_KEY, enabled: true },
};

const user = { id: 'u1', email: 'bob@example.com', firstName: 'Bob' };
const args = (extra: Partial<LoginTrackingArgs> = {}): LoginTrackingArgs => ({
  action: AuditAction.LOGIN_SUCCESS,
  user,
  ip: '203.0.113.7',
  deviceId: 'device-abc',
  ...extra,
});

describe('LoginTracker', () => {
  let findFirst: ReturnType<typeof vi.fn>;
  let create: ReturnType<typeof vi.fn>;
  let enqueue: ReturnType<typeof vi.fn>;
  let audit: AuditService;
  let tracker: LoginTracker;

  /** Réponses successives de `findFirst` : [historique, signal connu, alerte récente]. */
  const history = (...answers: Array<{ id: string } | null>) => {
    answers.forEach((a) => findFirst.mockResolvedValueOnce(a));
  };

  beforeEach(() => {
    findFirst = vi.fn().mockResolvedValue(null);
    create = vi.fn().mockResolvedValue({});
    enqueue = vi.fn().mockResolvedValue(undefined);
    const prisma = { auditLog: { findFirst, create, deleteMany: vi.fn() } };
    audit = new AuditService(prisma as never, options);
    tracker = new LoginTracker(prisma as never, options, audit, {
      enqueue,
    } as never);
  });

  describe('isNewDevice', () => {
    it('is false on the very first login (no history)', async () => {
      history(null);
      expect(await tracker.isNewDevice(args())).toBe(false);
      expect(findFirst).toHaveBeenCalledTimes(1);
    });

    it('is true when neither the device nor the IP were ever seen', async () => {
      history({ id: 'old' }, null);
      expect(await tracker.isNewDevice(args())).toBe(true);
    });

    it('is false when the device or the IP were already seen', async () => {
      history({ id: 'old' }, { id: 'seen' });
      expect(await tracker.isNewDevice(args())).toBe(false);
    });

    it('looks the signals up by blind index, scoped to the user and login actions', async () => {
      history({ id: 'old' }, null);
      await tracker.isNewDevice(args());
      expect(findFirst).toHaveBeenNthCalledWith(1, {
        where: {
          actorUserId: 'u1',
          action: { in: ['LOGIN_SUCCESS', 'LOGIN_RECOVERY_SUCCESS'] },
        },
        select: { id: true },
      });
      expect(findFirst).toHaveBeenNthCalledWith(2, {
        where: {
          actorUserId: 'u1',
          action: { in: ['LOGIN_SUCCESS', 'LOGIN_RECOVERY_SUCCESS'] },
          OR: [
            { deviceHash: audit.deviceHashFor('device-abc') },
            { ipHash: audit.ipHashFor('203.0.113.7') },
          ],
        },
        select: { id: true },
      });
    });

    it('falls back to the IP alone when there is no device id', async () => {
      history({ id: 'old' }, null);
      await tracker.isNewDevice(args({ deviceId: undefined }));
      expect(findFirst.mock.calls[1][0].where.OR).toEqual([
        { ipHash: audit.ipHashFor('203.0.113.7') },
      ]);
    });

    it('uses the device alone when there is no IP', async () => {
      history({ id: 'old' }, null);
      await tracker.isNewDevice(args({ ip: undefined }));
      expect(findFirst.mock.calls[1][0].where.OR).toEqual([
        { deviceHash: audit.deviceHashFor('device-abc') },
      ]);
    });

    it('is false when there is no signal at all (cannot judge)', async () => {
      history({ id: 'old' });
      expect(
        await tracker.isNewDevice(args({ ip: undefined, deviceId: undefined })),
      ).toBe(false);
      expect(findFirst).toHaveBeenCalledTimes(1);
    });
  });

  describe('recordLogin', () => {
    it('records the login and alerts on a new device', async () => {
      history({ id: 'old' }, null, null);

      await tracker.recordLogin(args());

      const recorded = create.mock.calls.map((c) => c[0].data.action);
      expect(recorded).toEqual(['LOGIN_SUCCESS', 'NEW_DEVICE_ALERT_SENT']);
      expect(enqueue).toHaveBeenCalledWith(
        'USER_NEW_DEVICE_LOGIN',
        expect.objectContaining({
          userId: 'u1',
          email: 'bob@example.com',
          firstName: 'Bob',
          ip: '203.0.113.7',
          source: 'web',
          occurredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        }),
      );
    });

    it('evaluates novelty BEFORE writing the current login row', async () => {
      const order: string[] = [];
      findFirst.mockImplementation(async () => {
        order.push('query');
        return order.length === 1 ? { id: 'old' } : null;
      });
      create.mockImplementation(async () => {
        order.push('write');
        return {};
      });
      await tracker.recordLogin(args());
      expect(order.indexOf('write')).toBeGreaterThan(1);
      expect(order.slice(0, 2)).toEqual(['query', 'query']);
    });

    it('records but does not alert on a known device', async () => {
      history({ id: 'old' }, { id: 'seen' });
      await tracker.recordLogin(args());
      expect(create).toHaveBeenCalledTimes(1);
      expect(enqueue).not.toHaveBeenCalled();
    });

    it('does not alert on the first login', async () => {
      history(null);
      await tracker.recordLogin(args());
      expect(enqueue).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(1);
    });

    it('alerts at most once per hour', async () => {
      history({ id: 'old' }, null, { id: 'recent-alert' });
      await tracker.recordLogin(args());
      expect(enqueue).not.toHaveBeenCalled();
      expect(create.mock.calls.map((c) => c[0].data.action)).toEqual([
        'LOGIN_SUCCESS',
      ]);
      const cooldownQuery = findFirst.mock.calls[2][0].where;
      expect(cooldownQuery.action).toBe('NEW_DEVICE_ALERT_SENT');
      expect(cooldownQuery.createdAt.gt).toBeInstanceOf(Date);
    });

    it('uses the cooldown window of one hour', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-31T12:00:00Z'));
      try {
        history({ id: 'old' }, null, null);
        await tracker.recordLogin(args());
        expect(findFirst).toHaveBeenNthCalledWith(3, {
          where: {
            actorUserId: 'u1',
            action: 'NEW_DEVICE_ALERT_SENT',
            createdAt: { gt: new Date('2026-10-31T11:00:00Z') },
          },
          select: { id: true },
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('also tracks recovery-code logins', async () => {
      history({ id: 'old' }, { id: 'seen' });
      await tracker.recordLogin(
        args({ action: AuditAction.LOGIN_RECOVERY_SUCCESS }),
      );
      expect(create.mock.calls[0][0].data.action).toBe(
        'LOGIN_RECOVERY_SUCCESS',
      );
    });

    it('never throws and still records the login when detection fails', async () => {
      findFirst.mockRejectedValue(new Error('db down'));
      await expect(tracker.recordLogin(args())).resolves.toBeUndefined();
      expect(create).toHaveBeenCalledTimes(1);
      expect(enqueue).not.toHaveBeenCalled();
    });

    it('does not alert when only the detection failed (no novelty assumed), and logs it', async () => {
      const logged = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const failure = new Error('db down');
      findFirst.mockRejectedValueOnce(failure);

      await tracker.recordLogin(args());

      expect(enqueue).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledWith(
        'New-device detection failed',
        failure.stack,
      );
      logged.mockRestore();
    });

    it('never throws when enqueueing the alert fails', async () => {
      history({ id: 'old' }, null, null);
      enqueue.mockRejectedValue('queue down');
      await expect(tracker.recordLogin(args())).resolves.toBeUndefined();
      expect(create.mock.calls.map((c) => c[0].data.action)).toEqual([
        'LOGIN_SUCCESS',
      ]);
    });
  });
});
