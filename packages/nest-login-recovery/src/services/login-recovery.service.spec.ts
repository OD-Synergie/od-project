import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import { LoginRecoveryService } from './login-recovery.service';
import { LoginRecoveryCodeService } from './login-recovery-code.service';
import { OutboxEventType } from '../login-recovery.types';
import { InvalidLoginRecoveryCodeException } from '../exceptions/invalid-login-recovery-code.exception';

describe('LoginRecoveryService', () => {
  const expiresAt = new Date('2026-01-01T00:05:00.000Z');
  let prisma: {
    user: { update: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let txClient: {
    user: { update: ReturnType<typeof vi.fn> };
  };
  let outbox: { enqueue: ReturnType<typeof vi.fn> };
  let codes: {
    issue: ReturnType<typeof vi.fn>;
    match: ReturnType<typeof vi.fn>;
    markUsed: ReturnType<typeof vi.fn>;
    isDailyQuotaReached: ReturnType<typeof vi.fn>;
  };
  let service: LoginRecoveryService;

  beforeEach(() => {
    txClient = { user: { update: vi.fn().mockResolvedValue(undefined) } };
    prisma = {
      user: { update: vi.fn() },
      // Exécute le callback avec un client tx mocké, comme le ferait Prisma.
      $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(txClient)),
    };
    outbox = { enqueue: vi.fn().mockResolvedValue(undefined) };
    codes = {
      issue: vi.fn().mockResolvedValue({ code: '123456', expiresAt }),
      match: vi.fn().mockResolvedValue({ id: 'c1' }),
      markUsed: vi.fn().mockResolvedValue(true),
      isDailyQuotaReached: vi.fn().mockResolvedValue(false),
    };
    service = new LoginRecoveryService(
      prisma as unknown as PrismaClient,
      outbox as unknown as OutboxService,
      codes as unknown as LoginRecoveryCodeService,
    );
  });

  describe('issueCode', () => {
    it('issues a new code and enqueues the mail in its own transaction when no tx is given', async () => {
      const issued = await service.issueCode({
        userId: 'u1',
        email: 'jane@example.com',
        firstName: 'Jane',
      });

      expect(issued).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(codes.isDailyQuotaReached).toHaveBeenCalledWith('u1', txClient);
      expect(codes.issue).toHaveBeenCalledWith('u1', txClient);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_LOGIN_RECOVERY_CODE,
        {
          userId: 'u1',
          email: 'jane@example.com',
          firstName: 'Jane',
          otp: '123456',
          expiresAt: expiresAt.toISOString(),
        },
        txClient,
      );
    });

    it('reuses the provided transaction instead of opening a new one', async () => {
      const providedTx = {} as never;

      await service.issueCode(
        { userId: 'u1', email: 'jane@example.com', firstName: 'Jane' },
        providedTx,
      );

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(codes.issue).toHaveBeenCalledWith('u1', providedTx);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_LOGIN_RECOVERY_CODE,
        expect.any(Object),
        providedTx,
      );
    });

    it('issues nothing and returns false once the daily quota is reached', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);

      const issued = await service.issueCode({
        userId: 'u1',
        email: 'jane@example.com',
        firstName: 'Jane',
      });

      expect(issued).toBe(false);
      expect(codes.issue).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('verifyCode', () => {
    it('rejects a code that does not match, without unblocking the account', async () => {
      codes.match.mockResolvedValue(null);

      await expect(
        service.verifyCode({ userId: 'u1', otp: '000000' }),
      ).rejects.toBeInstanceOf(InvalidLoginRecoveryCodeException);
      expect(codes.match).toHaveBeenCalledWith('u1', '000000');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('marks the code used and unblocks the account atomically on success', async () => {
      const result = await service.verifyCode({ userId: 'u1', otp: '123456' });

      expect(result).toEqual({ userId: 'u1' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(codes.markUsed).toHaveBeenCalledWith('c1', txClient);
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { isBlocked: false },
      });
    });

    it('rejects and does not unblock when a concurrent request already consumed the code', async () => {
      codes.markUsed.mockResolvedValue(false);

      await expect(
        service.verifyCode({ userId: 'u1', otp: '123456' }),
      ).rejects.toThrow(InvalidLoginRecoveryCodeException);
      expect(txClient.user.update).not.toHaveBeenCalled();
    });
  });
});
