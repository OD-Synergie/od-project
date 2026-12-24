import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import { TwoFactorService } from './two-factor.service';
import { TwoFactorCodeService } from './two-factor-code.service';
import { TotpService } from './totp.service';
import { OutboxEventType } from '../two-factor.types';
import { InvalidTwoFactorCodeException } from '../exceptions/invalid-two-factor-code.exception';

describe('TwoFactorService', () => {
  const expiresAt = new Date('2026-01-01T00:05:00.000Z');
  const txClient = { marker: 'tx' };
  let prisma: { $transaction: ReturnType<typeof vi.fn> };
  let outbox: { enqueue: ReturnType<typeof vi.fn> };
  let codes: {
    issue: ReturnType<typeof vi.fn>;
    match: ReturnType<typeof vi.fn>;
    markUsed: ReturnType<typeof vi.fn>;
    isDailyQuotaReached: ReturnType<typeof vi.fn>;
    hasUsableCode: ReturnType<typeof vi.fn>;
  };
  let totp: {
    verify: ReturnType<typeof vi.fn>;
    resetFailures: ReturnType<typeof vi.fn>;
  };
  let service: TwoFactorService;
  const recipient = {
    userId: 'u1',
    email: 'jane@example.com',
    firstName: 'Jane',
  };

  beforeEach(() => {
    prisma = {
      $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(txClient)),
    };
    outbox = { enqueue: vi.fn().mockResolvedValue(undefined) };
    codes = {
      issue: vi.fn().mockResolvedValue({ code: '123456', expiresAt }),
      match: vi.fn().mockResolvedValue({ id: 'c1' }),
      markUsed: vi.fn().mockResolvedValue(true),
      isDailyQuotaReached: vi.fn().mockResolvedValue(false),
      hasUsableCode: vi.fn().mockResolvedValue(false),
    };
    totp = {
      verify: vi.fn(),
      resetFailures: vi.fn().mockResolvedValue(undefined),
    };
    service = new TwoFactorService(
      prisma as unknown as PrismaClient,
      outbox as unknown as OutboxService,
      codes as unknown as TwoFactorCodeService,
      totp as unknown as TotpService,
    );
  });

  describe('isRequired / isMandatory', () => {
    it('always requires the second factor for an admin, even when not enabled', () => {
      expect(
        service.isRequired({
          role: 'ADMIN',
          twoFactorEnabled: false,
          twoFactorMethod: 'EMAIL',
        }),
      ).toBe(true);
      expect(service.isMandatory({ role: 'ADMIN' })).toBe(true);
    });

    it('requires it for a user only when enabled', () => {
      expect(
        service.isRequired({
          role: 'USER',
          twoFactorEnabled: false,
          twoFactorMethod: 'EMAIL',
        }),
      ).toBe(false);
      expect(
        service.isRequired({
          role: 'USER',
          twoFactorEnabled: true,
          twoFactorMethod: 'EMAIL',
        }),
      ).toBe(true);
      expect(service.isMandatory({ role: 'USER' })).toBe(false);
    });
  });

  describe('issueCode', () => {
    it('issues a new code and enqueues the mail in one transaction', async () => {
      await expect(service.issueCode(recipient)).resolves.toBe(true);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(codes.issue).toHaveBeenCalledWith('u1', txClient);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_TWO_FACTOR_CODE,
        {
          ...recipient,
          otp: '123456',
          expiresAt: expiresAt.toISOString(),
        },
        txClient,
      );
    });

    it('reuses the transaction it is given', async () => {
      const tx = { marker: 'outer' };
      await service.issueCode(recipient, tx as never);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(codes.issue).toHaveBeenCalledWith('u1', tx);
    });

    it('issues nothing once the daily quota is reached', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);

      await expect(service.issueCode(recipient)).resolves.toBe(false);
      expect(codes.issue).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('issueLoginCode', () => {
    it('sends a code when none is usable', async () => {
      await expect(service.issueLoginCode(recipient)).resolves.toBe('sent');
      expect(codes.hasUsableCode).toHaveBeenCalledWith('u1', txClient);
      expect(codes.issue).toHaveBeenCalledWith('u1', txClient);
      expect(outbox.enqueue).toHaveBeenCalled();
    });

    it('sends nothing and keeps the pending code when one is still usable', async () => {
      codes.hasUsableCode.mockResolvedValue(true);

      await expect(service.issueLoginCode(recipient)).resolves.toBe(
        'already-sent',
      );
      expect(codes.issue).not.toHaveBeenCalled();
      expect(codes.isDailyQuotaReached).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it('reports the daily quota', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);

      await expect(service.issueLoginCode(recipient)).resolves.toBe(
        'quota-reached',
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('verifyCode', () => {
    it('consumes the code when it matches', async () => {
      await service.verifyCode({ userId: 'u1', otp: '123456' });

      expect(codes.match).toHaveBeenCalledWith('u1', '123456');
      expect(codes.markUsed).toHaveBeenCalledWith('c1');
    });

    it('rejects a code that does not match, without consuming anything', async () => {
      codes.match.mockResolvedValue(null);

      await expect(
        service.verifyCode({ userId: 'u1', otp: '000000' }),
      ).rejects.toBeInstanceOf(InvalidTwoFactorCodeException);
      expect(codes.markUsed).not.toHaveBeenCalled();
    });

    it('rejects when a concurrent request consumed the code first', async () => {
      codes.markUsed.mockResolvedValue(false);

      await expect(
        service.verifyCode({ userId: 'u1', otp: '123456' }),
      ).rejects.toBeInstanceOf(InvalidTwoFactorCodeException);
    });
  });

  describe('requiresTotpEnrollment', () => {
    it('is true for an admin without an authenticator app', () => {
      expect(
        service.requiresTotpEnrollment({
          role: 'ADMIN',
          twoFactorMethod: 'EMAIL',
        }),
      ).toBe(true);
    });

    it('is false once the admin enrolled, and never for a user', () => {
      expect(
        service.requiresTotpEnrollment({
          role: 'ADMIN',
          twoFactorMethod: 'TOTP',
        }),
      ).toBe(false);
      expect(
        service.requiresTotpEnrollment({
          role: 'USER',
          twoFactorMethod: 'EMAIL',
        }),
      ).toBe(false);
    });
  });

  describe('methodFor', () => {
    it('uses TOTP only for an admin who confirmed an authenticator app', () => {
      expect(
        service.methodFor({ role: 'ADMIN', twoFactorMethod: 'TOTP' }),
      ).toBe('TOTP');
      expect(
        service.methodFor({ role: 'ADMIN', twoFactorMethod: 'EMAIL' }),
      ).toBe('EMAIL');
      expect(service.methodFor({ role: 'USER', twoFactorMethod: 'TOTP' })).toBe(
        'EMAIL',
      );
    });
  });

  describe('verify', () => {
    const emailAdmin = {
      id: 'u1',
      role: 'ADMIN',
      twoFactorMethod: 'EMAIL',
    } as const;
    const totpAdmin = {
      id: 'u1',
      role: 'ADMIN',
      twoFactorMethod: 'TOTP',
    } as const;

    it('checks the emailed code for the EMAIL method', async () => {
      await expect(service.verify(emailAdmin, '123456')).resolves.toEqual({
        status: 'valid',
        via: 'email',
      });
      expect(codes.match).toHaveBeenCalledWith('u1', '123456');
      expect(totp.verify).not.toHaveBeenCalled();
    });

    it('reports a wrong emailed code as invalid instead of throwing', async () => {
      codes.match.mockResolvedValue(null);

      await expect(service.verify(emailAdmin, '123456')).resolves.toEqual({
        status: 'invalid',
      });
    });

    it('rethrows an unexpected error of the EMAIL method', async () => {
      codes.match.mockRejectedValue(new Error('db down'));

      await expect(service.verify(emailAdmin, '123456')).rejects.toThrow(
        'db down',
      );
    });

    it('delegates to the TOTP service for the TOTP method, without any email code', async () => {
      totp.verify.mockResolvedValue({ status: 'locked' });

      await expect(service.verify(totpAdmin, 'ABCD-EFGH')).resolves.toEqual({
        status: 'locked',
      });
      expect(totp.verify).toHaveBeenCalledWith('u1', 'ABCD-EFGH');
      expect(codes.match).not.toHaveBeenCalled();
    });
  });

  it('resets the TOTP failures when the account is unblocked', async () => {
    const tx = { marker: 'tx' };
    await service.onAccountUnblocked('u1', tx as never);
    expect(totp.resetFailures).toHaveBeenCalledWith('u1', tx);
  });
});
