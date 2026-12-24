import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidPasswordResetCodeException } from '@od-project/nest-password-reset';
import { TotpEnrollmentRequiredException } from '@od-project/nest-two-factor';
import { AuthService } from './auth.service';

const user = {
  id: 'user-1',
  firstName: 'John',
  email: 'john@example.com',
};

const usersService = { findUserByEmail: vi.fn(), findUserById: vi.fn() };
const passwordService = { hash: vi.fn() };
const sessions = { closeAll: vi.fn() };
const passwordReset = { requestCode: vi.fn(), resetPasswordWithCode: vi.fn() };
const twoFactor = {
  onAccountUnblocked: vi.fn(),
  requiresTotpEnrollment: vi.fn(),
};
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

  it('sends a CODE on a forgotten password', async () => {
    await service.forgotPassword('john@example.com');

    expect(passwordReset.requestCode).toHaveBeenCalledWith({
      userId: 'user-1',
      email: 'john@example.com',
      firstName: 'John',
    });
  });

  it('consumes the code and closes the sessions', async () => {
    const outcome = { userId: 'user-1', activatedAdmin: false };
    passwordReset.resetPasswordWithCode.mockResolvedValue(outcome);

    await expect(
      service.resetPassword('john@example.com', '123456', 'New1!'),
    ).resolves.toEqual(outcome);

    expect(passwordReset.resetPasswordWithCode).toHaveBeenCalledWith({
      userId: 'user-1',
      code: '123456',
      newPasswordHash: 'new-hash',
    });
    expect(sessions.closeAll).toHaveBeenCalledWith('user-1');
  });

  it('answers an unknown email like a wrong code, after the same hash', async () => {
    usersService.findUserByEmail.mockResolvedValue(null);

    await expect(
      service.resetPassword('ghost@example.com', '123456', 'New1!'),
    ).rejects.toBeInstanceOf(InvalidPasswordResetCodeException);
    expect(passwordService.hash).toHaveBeenCalledWith('New1!');
    expect(passwordReset.resetPasswordWithCode).not.toHaveBeenCalled();
  });

  it('opens no session for an admin who has yet to enrol an authenticator app', () => {
    twoFactor.requiresTotpEnrollment.mockReturnValue(true);
    expect(() => service['assertMayOpenSession'](user as never)).toThrow(
      TotpEnrollmentRequiredException,
    );

    twoFactor.requiresTotpEnrollment.mockReturnValue(false);
    expect(() => service['assertMayOpenSession'](user as never)).not.toThrow();
  });
});
