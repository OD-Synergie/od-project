import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PrismaClient, Prisma } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import { EmailVerificationService } from './email-verification.service';
import { EmailVerificationCodeService } from './email-verification-code.service';
import { OutboxEventType } from '../email-verification.types';
import { EmailNotVerifiedException } from '../exceptions/email-not-verified.exception';
import { InvalidVerificationCodeException } from '../exceptions/invalid-verification-code.exception';

describe('EmailVerificationService', () => {
  const expiresAt = new Date('2026-01-01T00:05:00.000Z');
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let txClient: { user: { update: ReturnType<typeof vi.fn> } };
  let outbox: { enqueue: ReturnType<typeof vi.fn> };
  let codes: {
    issue: ReturnType<typeof vi.fn>;
    match: ReturnType<typeof vi.fn>;
    markUsed: ReturnType<typeof vi.fn>;
    isDailyQuotaReached: ReturnType<typeof vi.fn>;
  };
  let service: EmailVerificationService;

  beforeEach(() => {
    txClient = { user: { update: vi.fn().mockResolvedValue(undefined) } };
    prisma = {
      user: { findUnique: vi.fn(), update: vi.fn() },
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
    service = new EmailVerificationService(
      prisma as unknown as PrismaClient,
      outbox as unknown as OutboxService,
      codes as unknown as EmailVerificationCodeService,
    );
  });

  describe('assertVerified', () => {
    it('resolves when the user has emailVerifiedAt', async () => {
      prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: new Date() });
      await expect(service.assertVerified('u1')).resolves.toBeUndefined();
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'u1' },
        select: { emailVerifiedAt: true },
      });
    });

    it('throws when the user is not verified', async () => {
      prisma.user.findUnique.mockResolvedValue({ emailVerifiedAt: null });
      await expect(service.assertVerified('u1')).rejects.toBeInstanceOf(
        EmailNotVerifiedException,
      );
    });

    it('throws when the user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.assertVerified('u1')).rejects.toBeInstanceOf(
        EmailNotVerifiedException,
      );
    });
  });

  // ============================================
  // Variante code à 6 chiffres
  // ============================================
  describe('issueCode', () => {
    it('creates a code and enqueues the CODE mail within the caller transaction', async () => {
      const tx = { __tx: true } as unknown as Prisma.TransactionClient;
      await service.issueCode({
        userId: 'u1',
        email: 'jane@example.com',
        firstName: 'Jane',
        tx,
      });

      expect(codes.issue).toHaveBeenCalledWith('u1', tx);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_EMAIL_VERIFICATION_CODE,
        {
          userId: 'u1',
          email: 'jane@example.com',
          firstName: 'Jane',
          code: '123456',
          expiresAt: expiresAt.toISOString(),
        },
        tx,
      );
    });
  });

  describe('resendCode', () => {
    it('issues a new code and enqueues the mail in one transaction', async () => {
      const sent = await service.resendCode({
        userId: 'u1',
        email: 'jane@example.com',
        firstName: 'Jane',
      });

      expect(sent).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(codes.isDailyQuotaReached).toHaveBeenCalledWith('u1', txClient);
      expect(codes.issue).toHaveBeenCalledWith('u1', txClient);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_EMAIL_VERIFICATION_CODE,
        expect.objectContaining({ userId: 'u1', code: '123456' }),
        txClient,
      );
    });

    it('sends nothing and returns false once the daily quota is reached', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);

      const sent = await service.resendCode({
        userId: 'u1',
        email: 'a@b.c',
        firstName: 'A',
      });

      expect(sent).toBe(false);
      expect(codes.issue).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('verifyCode', () => {
    it('marks the user verified and the code used, atomically', async () => {
      const result = await service.verifyCode({ userId: 'u1', code: '123456' });

      expect(result).toEqual({ userId: 'u1' });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { emailVerifiedAt: expect.any(Date) },
      });
      expect(codes.markUsed).toHaveBeenCalledWith('c1', txClient);
    });

    it('rejects without verifying when a concurrent request already consumed the code', async () => {
      codes.markUsed.mockResolvedValue(false);

      await expect(
        service.verifyCode({ userId: 'u1', code: '123456' }),
      ).rejects.toBeInstanceOf(InvalidVerificationCodeException);
      expect(txClient.user.update).not.toHaveBeenCalled();
    });

    it('rejects a code that does not match, without verifying the email', async () => {
      codes.match.mockResolvedValue(null);

      await expect(
        service.verifyCode({ userId: 'u1', code: '000000' }),
      ).rejects.toBeInstanceOf(InvalidVerificationCodeException);
      expect(codes.match).toHaveBeenCalledWith('u1', '000000');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
