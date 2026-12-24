import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidPasswordResetCodeException } from '@od-project/nest-password-reset';
import { Role } from '@od-project/nest-users';
import { AdminInvitationService } from './admin-invitation.service';

const admin = { id: 'admin-1', firstName: 'Alice', role: Role.ADMIN };
const users = { findUserByEmail: vi.fn() };
const passwordReset = {
  exchangeCodeForToken: vi.fn(),
  sendInvitationCode: vi.fn(),
};
const rateLimiter = { tryAcquire: vi.fn() };
const prisma = { user: { count: vi.fn() } };

describe('AdminInvitationService', () => {
  const service = new AdminInvitationService(
    users as never,
    passwordReset as never,
    rateLimiter as never,
    prisma as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    users.findUserByEmail.mockResolvedValue(admin);
    prisma.user.count.mockResolvedValue(1);
    rateLimiter.tryAcquire.mockReturnValue(true);
    passwordReset.exchangeCodeForToken.mockResolvedValue({ token: 'tok' });
  });

  it('exchanges the code of a pending admin for a reset token', async () => {
    await expect(
      service.verifyCode('a@example.com', '123456'),
    ).resolves.toEqual({ resetToken: 'tok' });
    expect(passwordReset.exchangeCodeForToken).toHaveBeenCalledWith({
      userId: 'admin-1',
      code: '123456',
    });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: { id: 'admin-1', emailVerifiedAt: null },
    });
  });

  it('sends a new code to a pending admin', async () => {
    await service.resendCode('a@example.com');

    expect(passwordReset.sendInvitationCode).toHaveBeenCalledWith({
      userId: 'admin-1',
      email: 'a@example.com',
      firstName: 'Alice',
    });
  });

  it.each([
    ['an unknown email', () => users.findUserByEmail.mockResolvedValue(null)],
    [
      'a plain user',
      () =>
        users.findUserByEmail.mockResolvedValue({ ...admin, role: Role.USER }),
    ],
    ['an active admin', () => prisma.user.count.mockResolvedValue(0)],
  ])('%s: same error as a wrong code, and no mail', async (_case, arrange) => {
    arrange();

    await expect(
      service.verifyCode('a@example.com', '123456'),
    ).rejects.toBeInstanceOf(InvalidPasswordResetCodeException);
    await expect(service.resendCode('a@example.com')).resolves.toBeUndefined();
    expect(passwordReset.exchangeCodeForToken).not.toHaveBeenCalled();
    expect(passwordReset.sendInvitationCode).not.toHaveBeenCalled();
  });

  it('looks nothing up beyond the request limit', async () => {
    rateLimiter.tryAcquire.mockReturnValue(false);

    await service.resendCode('a@example.com');

    expect(rateLimiter.tryAcquire).toHaveBeenCalledWith('a@example.com');
    expect(users.findUserByEmail).not.toHaveBeenCalled();
  });
});
