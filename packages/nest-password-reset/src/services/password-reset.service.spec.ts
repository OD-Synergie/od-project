import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import { PasswordResetService } from './password-reset.service';
import { PasswordResetTokenService } from './password-reset-token.service';
import { PasswordResetCodeService } from './password-reset-code.service';
import { OutboxEventType } from '../password-reset.types';
import { InvalidPasswordResetTokenException } from '../exceptions/invalid-password-reset-token.exception';

describe('PasswordResetService', () => {
  const expiresAt = new Date('2026-01-01T00:05:00.000Z');
  let prisma: {
    user: { update: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let txClient: {
    user: {
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    loginAttempt: { updateMany: ReturnType<typeof vi.fn> };
  };
  let outbox: { enqueue: ReturnType<typeof vi.fn> };
  let tokens: {
    generateToken: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    hash: ReturnType<typeof vi.fn>;
    findByHash: ReturnType<typeof vi.fn>;
    markUsed: ReturnType<typeof vi.fn>;
    invalidateAllForUser: ReturnType<typeof vi.fn>;
    hasUsableToken: ReturnType<typeof vi.fn>;
  };
  let codes: {
    issue: ReturnType<typeof vi.fn>;
    match: ReturnType<typeof vi.fn>;
    isDailyQuotaReached: ReturnType<typeof vi.fn>;
    markUsed: ReturnType<typeof vi.fn>;
    invalidateAllForUser: ReturnType<typeof vi.fn>;
  };
  let service: PasswordResetService;

  beforeEach(() => {
    txClient = {
      user: {
        update: vi.fn().mockResolvedValue(undefined),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      loginAttempt: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    prisma = {
      user: { update: vi.fn() },
      // Exécute le callback avec un client tx mocké, comme le ferait Prisma.
      $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(txClient)),
    };
    outbox = { enqueue: vi.fn().mockResolvedValue(undefined) };
    tokens = {
      generateToken: vi
        .fn()
        .mockReturnValue({ token: 'plain-token', tokenHash: 'hashed-token' }),
      create: vi.fn().mockResolvedValue(expiresAt),
      hash: vi.fn((t: string) => `hash(${t})`),
      findByHash: vi.fn(),
      markUsed: vi.fn().mockResolvedValue(true),
      invalidateAllForUser: vi.fn().mockResolvedValue(undefined),
      hasUsableToken: vi.fn().mockResolvedValue(false),
    };
    codes = {
      issue: vi.fn().mockResolvedValue({ code: '123456', expiresAt }),
      match: vi.fn().mockResolvedValue({ id: 'c1' }),
      isDailyQuotaReached: vi.fn().mockResolvedValue(false),
      markUsed: vi.fn().mockResolvedValue(true),
      invalidateAllForUser: vi.fn().mockResolvedValue(undefined),
    };
    service = new PasswordResetService(
      prisma as unknown as PrismaClient,
      outbox as unknown as OutboxService,
      tokens as unknown as PasswordResetTokenService,
      codes as unknown as PasswordResetCodeService,
    );
  });

  describe('requestReset', () => {
    const user = { userId: 'u1', email: 'jane@example.com', firstName: 'Jane' };
    const expiry = { expiresAt: expiresAt.toISOString() };

    it('issues a link and enqueues the mail in one transaction', async () => {
      await expect(service.requestReset(user)).resolves.toBe('link');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tokens.hasUsableToken).toHaveBeenCalledWith('u1', txClient);
      expect(tokens.create).toHaveBeenCalledWith(
        'u1',
        'hashed-token',
        txClient,
      );
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_PASSWORD_RESET,
        { ...user, ...expiry, token: 'plain-token' },
        txClient,
      );
    });

    it('never cancels nor replaces a link still valid', async () => {
      tokens.hasUsableToken.mockResolvedValue(true);

      await expect(service.requestReset(user)).resolves.toBe('none');

      expect(tokens.invalidateAllForUser).not.toHaveBeenCalled();
      expect(tokens.create).not.toHaveBeenCalled();
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });

    it("runs in the caller's transaction and passes the reason to the mail", async () => {
      const callerTx = { marker: 'caller' };

      await service.requestReset(
        { ...user, reason: 'code-quota' },
        callerTx as never,
      );

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_PASSWORD_RESET,
        {
          ...user,
          ...expiry,
          token: 'plain-token',
          reason: 'code-quota',
        },
        callerTx,
      );
    });
  });

  describe('resetPassword', () => {
    it('throws when the token is unknown', async () => {
      tokens.findByHash.mockResolvedValue(null);
      await expect(
        service.resetPassword({ token: 'tok', newPasswordHash: 'h' }),
      ).rejects.toBeInstanceOf(InvalidPasswordResetTokenException);
    });

    it('throws when the token is already used', async () => {
      tokens.findByHash.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        expiresAt: new Date(Date.now() + 1000),
        usedAt: new Date(),
      });
      await expect(
        service.resetPassword({ token: 'tok', newPasswordHash: 'h' }),
      ).rejects.toBeInstanceOf(InvalidPasswordResetTokenException);
    });

    it('throws when the token is expired', async () => {
      tokens.findByHash.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        expiresAt: new Date(Date.now() - 1000),
        usedAt: null,
      });
      await expect(
        service.resetPassword({ token: 'tok', newPasswordHash: 'h' }),
      ).rejects.toBeInstanceOf(InvalidPasswordResetTokenException);
    });

    it('hashes the plaintext token before lookup', async () => {
      tokens.findByHash.mockResolvedValue(null);
      await service
        .resetPassword({ token: 'plaintext', newPasswordHash: 'h' })
        .catch(() => undefined);
      expect(tokens.hash).toHaveBeenCalledWith('plaintext');
      expect(tokens.findByHash).toHaveBeenCalledWith('hash(plaintext)');
    });

    it('does not treat a token expiring at exactly "now" as already expired (boundary: < not <=)', async () => {
      const now = new Date('2026-01-01T00:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      try {
        tokens.findByHash.mockResolvedValue({
          id: 't1',
          userId: 'u1',
          expiresAt: now,
          usedAt: null,
        });

        await expect(
          service.resetPassword({ token: 'tok', newPasswordHash: 'h' }),
        ).resolves.toEqual({ userId: 'u1', activatedAdmin: false });
      } finally {
        vi.useRealTimers();
      }
    });

    it('updates the password, unblocks the account, marks the token used and invalidates the others, atomically', async () => {
      tokens.findByHash.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        expiresAt: new Date(Date.now() + 1000),
        usedAt: null,
      });

      const result = await service.resetPassword({
        token: 'tok',
        newPasswordHash: 'new-hash',
      });

      expect(result).toEqual({ userId: 'u1', activatedAdmin: false });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { password: 'new-hash', isBlocked: false },
      });
      expect(txClient.loginAttempt.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1' },
        data: { failedAttempts: 0 },
      });
      expect(tokens.markUsed).toHaveBeenCalledWith('t1', txClient);
      expect(tokens.invalidateAllForUser).toHaveBeenCalledWith('u1', txClient);
    });

    it('rejects without writing the password when a concurrent request already used the token', async () => {
      tokens.findByHash.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        expiresAt: new Date(Date.now() + 1000),
        usedAt: null,
      });
      tokens.markUsed.mockResolvedValue(false);

      await expect(
        service.resetPassword({ token: 'tok', newPasswordHash: 'h' }),
      ).rejects.toBeInstanceOf(InvalidPasswordResetTokenException);
      expect(txClient.user.update).not.toHaveBeenCalled();
    });

    it('marks the email verified and reports the activation of a pending admin', async () => {
      tokens.findByHash.mockResolvedValue({
        id: 't1',
        userId: 'u1',
        expiresAt: new Date(Date.now() + 1000),
        usedAt: null,
      });
      txClient.user.updateMany.mockResolvedValueOnce({ count: 1 });

      await expect(
        service.resetPassword({ token: 'tok', newPasswordHash: 'h' }),
      ).resolves.toEqual({ userId: 'u1', activatedAdmin: true });
      expect(txClient.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', role: 'ADMIN', emailVerifiedAt: null },
        data: { emailVerifiedAt: expect.any(Date) },
      });
      expect(txClient.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', emailVerifiedAt: null },
        data: { emailVerifiedAt: expect.any(Date) },
      });
    });
  });

  describe('replacePassword', () => {
    it('writes the new password and cancels every pending link and code, atomically', async () => {
      await service.replacePassword('u1', 'new-hash');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { password: 'new-hash' },
      });
      expect(codes.invalidateAllForUser).toHaveBeenCalledWith('u1', txClient);
      expect(tokens.invalidateAllForUser).toHaveBeenCalledWith('u1', txClient);
    });
  });

  describe('requestCode', () => {
    const user = { userId: 'u1', email: 'jane@example.com', firstName: 'Jane' };
    const expiry = { expiresAt: expiresAt.toISOString() };

    it('issues a new code and enqueues the mail', async () => {
      await expect(service.requestCode(user)).resolves.toBe('code');

      expect(codes.issue).toHaveBeenCalledWith('u1', txClient);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_PASSWORD_RESET_CODE,
        { ...user, ...expiry, code: '123456' },
        txClient,
      );
    });

    it('sends a link instead once the daily quota of codes is reached', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);

      await expect(service.requestCode(user)).resolves.toBe('link');

      expect(codes.issue).not.toHaveBeenCalled();
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_PASSWORD_RESET,
        {
          ...user,
          ...expiry,
          token: 'plain-token',
          reason: 'code-quota',
        },
        txClient,
      );
    });

    it('sends nothing at the quota while a link is still valid', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);
      tokens.hasUsableToken.mockResolvedValue(true);

      await expect(service.requestCode(user)).resolves.toBe('none');
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('resetPasswordWithCode', () => {
    const args = { userId: 'u1', code: '123456', newPasswordHash: 'new-hash' };

    it('consumes the code, writes the password, unblocks the account and invalidates both codes and links', async () => {
      await expect(service.resetPasswordWithCode(args)).resolves.toEqual({
        userId: 'u1',
        activatedAdmin: false,
      });

      expect(codes.markUsed).toHaveBeenCalledWith('c1', txClient);
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { password: 'new-hash', isBlocked: false },
      });
      expect(txClient.loginAttempt.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1' },
        data: { failedAttempts: 0 },
      });
      expect(codes.invalidateAllForUser).toHaveBeenCalledWith('u1', txClient);
      expect(tokens.invalidateAllForUser).toHaveBeenCalledWith('u1', txClient);
    });

    it('reports the activation of a pending admin', async () => {
      txClient.user.updateMany.mockResolvedValueOnce({ count: 1 });

      await expect(service.resetPasswordWithCode(args)).resolves.toEqual({
        userId: 'u1',
        activatedAdmin: true,
      });
    });

    it.each([
      ['the code does not match', () => codes.match.mockResolvedValue(null)],
      [
        'a concurrent request already consumed the code',
        () => codes.markUsed.mockResolvedValue(false),
      ],
    ])(
      'rejects when %s, without writing the password',
      async (_label, arrange) => {
        arrange();

        await expect(service.resetPasswordWithCode(args)).rejects.toMatchObject(
          {
            errorCode: 'INVALID_PASSWORD_RESET_CODE',
          },
        );
        expect(txClient.user.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('sendInvitationCode', () => {
    const args = { userId: 'u1', email: 'jane@example.com', firstName: 'Jane' };

    it('issues a code and enqueues the invitation in the caller transaction', async () => {
      const tx = {};

      await expect(service.sendInvitationCode(args, tx as never)).resolves.toBe(
        true,
      );

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(codes.issue).toHaveBeenCalledWith('u1', tx);
      expect(outbox.enqueue).toHaveBeenCalledWith(
        OutboxEventType.USER_ADMIN_INVITATION,
        { ...args, code: '123456', expiresAt: expiresAt.toISOString() },
        tx,
      );
    });

    it('sends nothing once the daily quota is reached', async () => {
      codes.isDailyQuotaReached.mockResolvedValue(true);

      await expect(service.sendInvitationCode(args)).resolves.toBe(false);
      expect(outbox.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('exchangeCodeForToken', () => {
    it('consumes the code and returns a single-use reset token', async () => {
      await expect(
        service.exchangeCodeForToken({ userId: 'u1', code: '123456' }),
      ).resolves.toEqual({ token: 'plain-token' });

      expect(codes.markUsed).toHaveBeenCalledWith('c1', txClient);
      expect(codes.invalidateAllForUser).toHaveBeenCalledWith('u1', txClient);
      expect(tokens.create).toHaveBeenCalledWith(
        'u1',
        'hashed-token',
        txClient,
      );
    });

    it('issues no token for a wrong code', async () => {
      codes.match.mockResolvedValue(null);

      await expect(
        service.exchangeCodeForToken({ userId: 'u1', code: '000000' }),
      ).rejects.toMatchObject({ errorCode: 'INVALID_PASSWORD_RESET_CODE' });
      expect(tokens.create).not.toHaveBeenCalled();
    });

    it('issues no token when a concurrent request already consumed the code', async () => {
      codes.markUsed.mockResolvedValue(false);

      await expect(
        service.exchangeCodeForToken({ userId: 'u1', code: '123456' }),
      ).rejects.toMatchObject({ errorCode: 'INVALID_PASSWORD_RESET_CODE' });
      expect(tokens.create).not.toHaveBeenCalled();
    });
  });
});
