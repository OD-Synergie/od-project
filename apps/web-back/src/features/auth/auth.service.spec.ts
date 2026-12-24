import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityNoticeKind } from '@od-project/nest-audit';
import { AuthService } from './auth.service';

const user = {
  id: 'user-1',
  firstName: 'John',
  email: 'john@example.com',
};

const usersService = { findUserByEmail: vi.fn(), findUserById: vi.fn() };
const passwordService = { hash: vi.fn() };
const sessions = { closeAll: vi.fn() };
const passwordReset = { requestReset: vi.fn(), resetPassword: vi.fn() };
const twoFactor = { onAccountUnblocked: vi.fn() };
const trustedDevices = { revokeAll: vi.fn() };
const notifier = { notify: vi.fn() };

/** Dans l'ordre du constructeur d'`AuthCoreService`. */
function buildService() {
  const unused = {} as never;
  return new AuthService(
    usersService as never,
    unused, // TokenService
    passwordService as never,
    unused, // PasswordConfirmationService
    sessions as never,
    unused, // EmailVerificationService
    unused, // EmailResendRateLimiter
    passwordReset as never,
    { tryAcquire: () => true } as never,
    unused, // LoginRecoveryService
    unused, // LoginRecoveryRequestRateLimiter
    unused, // PrismaClient
    twoFactor as never,
    trustedDevices as never,
    unused, // TwoFactorResendRateLimiter
    notifier as never,
  );
}

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    vi.resetAllMocks();
    usersService.findUserByEmail.mockResolvedValue(user);
    usersService.findUserById.mockResolvedValue(user);
    passwordService.hash.mockResolvedValue('new-hash');
    service = buildService();
  });

  it('sends a reset LINK on a forgotten password', async () => {
    await service.forgotPassword('john@example.com');

    expect(passwordReset.requestReset).toHaveBeenCalledWith({
      userId: 'user-1',
      email: 'john@example.com',
      firstName: 'John',
    });
  });

  it('consumes the link token, closes the sessions and warns the owner', async () => {
    const outcome = { userId: 'user-1', activatedAdmin: false };
    passwordReset.resetPassword.mockResolvedValue(outcome);

    await expect(service.resetPassword('tok', 'New1!')).resolves.toEqual(
      outcome,
    );

    expect(passwordReset.resetPassword).toHaveBeenCalledWith({
      token: 'tok',
      newPasswordHash: 'new-hash',
    });
    expect(sessions.closeAll).toHaveBeenCalledWith('user-1');
    expect(notifier.notify).toHaveBeenCalledWith(
      user,
      SecurityNoticeKind.PASSWORD_CHANGED,
    );
  });

  it('closes nothing when the link is refused', async () => {
    passwordReset.resetPassword.mockRejectedValue(new Error('invalid'));

    await expect(service.resetPassword('tok', 'New1!')).rejects.toThrow(
      'invalid',
    );
    expect(sessions.closeAll).not.toHaveBeenCalled();
  });
});
