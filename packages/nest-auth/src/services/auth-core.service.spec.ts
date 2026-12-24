import {
  type AuditService,
  SecurityNoticeKind,
  type SecurityNotifier,
} from '@od-project/nest-audit';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  EmailVerificationService,
  EmailResendRateLimiter,
  EmailNotVerifiedException,
  InvalidVerificationCodeException,
} from '@od-project/nest-email-verification';
import {
  PasswordResetService,
  PasswordResetRequestRateLimiter,
} from '@od-project/nest-password-reset';
import {
  LoginRecoveryService,
  LoginRecoveryRequestRateLimiter,
  LoginRecoveryRequiredException,
  InvalidLoginRecoveryCodeException,
} from '@od-project/nest-login-recovery';
import {
  TwoFactorService,
  TrustedDeviceService,
  TwoFactorResendRateLimiter,
  InvalidTwoFactorCodeException,
  InvalidTotpCodeException,
  TwoFactorMandatoryException,
  TwoFactorResendUnavailableException,
  TotpEnrollmentRequiredException,
} from '@od-project/nest-two-factor';
import { AuthCoreService } from './auth-core.service';
import { PasswordConfirmationService } from './password-confirmation.service';
import { SessionService } from './session.service';
import type { LoginResult, MailRecipient, SessionResult } from '../auth.types';
import type { User } from '@od-project/nest-users';
import type { PrismaClient } from '@od-project/db-schema';
import {
  UsersService,
  Role,
  Gender,
  UserNotFoundException,
  DuplicateEmailException,
} from '@od-project/nest-users';
import type { TokenService } from '../ports/token-service.port';
import type { PasswordService } from '../ports/password-service.port';
import { RefreshTokenService } from './refresh-token.service';
import {
  InvalidCredentialsException,
  InvalidCurrentPasswordException,
} from '../exceptions/auth.exceptions';

/** Le résultat doit être une session ouverte (pas un défi du second facteur). */
function asSession(result: LoginResult | { kind: string }): SessionResult {
  if (result.kind !== 'session') {
    throw new Error(`session attendue, reçu ${result.kind}`);
  }
  return result as SessionResult;
}

const sendPasswordReset = vi.fn();
const refuseSession = vi.fn();

/** Ce qu'une app fournit : l'envoi du mail et sa condition d'ouverture. */
class TestAuthService extends AuthCoreService {
  protected override async sendPasswordReset(recipient: MailRecipient) {
    await sendPasswordReset(recipient);
  }
  protected override assertMayOpenSession(user: User) {
    refuseSession(user);
  }
  override afterPasswordReset(result: {
    userId: string;
    activatedAdmin: boolean;
  }) {
    return super.afterPasswordReset(result);
  }
}

describe('AuthCoreService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  let service: TestAuthService;
  let usersService: UsersService;
  let tokenService: TokenService;
  let passwordService: PasswordService;
  let refreshTokens: RefreshTokenService;
  let emailVerification: EmailVerificationService;
  let emailResendRateLimiter: EmailResendRateLimiter;
  let passwordReset: PasswordResetService;
  let passwordResetRateLimiter: PasswordResetRequestRateLimiter;
  let loginRecovery: LoginRecoveryService;
  let loginRecoveryRateLimiter: LoginRecoveryRequestRateLimiter;
  let prisma: PrismaClient;
  let audit: AuditService;
  let twoFactor: TwoFactorService;
  let trustedDevices: TrustedDeviceService;
  let twoFactorResendRateLimiter: TwoFactorResendRateLimiter;
  let notifier: SecurityNotifier;

  const mockUserWithPassword = {
    id: 'user-1',
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@example.com',
    role: Role.USER,
    isBlocked: false,
    tokenVersion: 0,
    twoFactorEnabled: false,
    twoFactorMethod: 'EMAIL' as 'EMAIL' | 'TOTP',
    isSuperAdmin: false,
    password: 'hashed',
  };

  beforeEach(() => {
    usersService = {
      findUserByEmailWithPassword: vi.fn(),
      findUserByEmail: vi.fn(),
      findUserById: vi.fn(),
      findUserInfosByUserId: vi.fn(),
      createUserTx: vi.fn(),
      createUserInfosTx: vi.fn(),
      incrementTokenVersion: vi.fn(),
      findPasswordHashById: vi.fn().mockResolvedValue('hashed'),
    } as unknown as UsersService;

    tokenService = {
      sign: vi.fn().mockResolvedValue('jwt-token'),
      signRefreshToken: vi.fn().mockResolvedValue('refresh-token'),
      verify: vi.fn(),
      verifyRefreshToken: vi.fn(),
      signTwoFactorChallenge: vi.fn().mockResolvedValue('challenge-token'),
      verifyTwoFactorChallenge: vi.fn(),
      hashToken: vi.fn().mockReturnValue('token-hash'),
    } as unknown as TokenService;

    passwordService = {
      hash: vi.fn().mockResolvedValue('hashed-pwd'),
      verify: vi.fn(),
    } as unknown as PasswordService;

    refreshTokens = {
      create: vi.fn(),
      findByTokenHash: vi.fn(),
      revokeIfActive: vi.fn().mockResolvedValue(true),
      revokeAllByUserId: vi.fn(),
    } as unknown as RefreshTokenService;

    emailVerification = {
      issueCode: vi.fn().mockResolvedValue(undefined),
      verifyCode: vi.fn().mockResolvedValue({ userId: 'user-1' }),
      resendCode: vi.fn().mockResolvedValue(undefined),
      // Par défaut : email vérifié → no-op. Les tests qui veulent simuler un
      // compte non-vérifié font `mockRejectedValue(new EmailNotVerifiedException())`.
      assertVerified: vi.fn().mockResolvedValue(undefined),
    } as unknown as EmailVerificationService;

    emailResendRateLimiter = {
      tryAcquire: vi.fn().mockReturnValue(true),
      reset: vi.fn(),
    } as unknown as EmailResendRateLimiter;

    passwordReset = {
      requestReset: vi.fn().mockResolvedValue('link'),
      replacePassword: vi.fn().mockResolvedValue(undefined),
    } as unknown as PasswordResetService;

    passwordResetRateLimiter = {
      tryAcquire: vi.fn().mockReturnValue(true),
      reset: vi.fn(),
    } as unknown as PasswordResetRequestRateLimiter;

    loginRecovery = {
      issueCode: vi.fn().mockResolvedValue(true),
      verifyCode: vi.fn().mockResolvedValue({ userId: 'user-1' }),
    } as unknown as LoginRecoveryService;

    loginRecoveryRateLimiter = {
      tryAcquire: vi.fn().mockReturnValue(true),
      reset: vi.fn(),
    } as unknown as LoginRecoveryRequestRateLimiter;

    prisma = {
      loginAttempt: {
        upsert: vi.fn().mockResolvedValue({ failedAttempts: 1 }),
        updateMany: vi.fn(),
      },
      user: {
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn(),
      },
      // $transaction : invoque le callback avec un tx-mock identique au prisma-mock.
      $transaction: vi.fn(async (cb: (tx: PrismaClient) => unknown) =>
        cb(prisma),
      ),
    } as unknown as PrismaClient;

    audit = {
      record: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    // Règle réelle (admin toujours, user s'il l'a activé), le reste simulé.
    twoFactor = {
      isRequired: vi.fn(
        (u: { role: string; twoFactorEnabled: boolean }) =>
          u.role === 'ADMIN' || u.twoFactorEnabled,
      ),
      isMandatory: vi.fn((u: { role: string }) => u.role === 'ADMIN'),
      methodFor: vi.fn((u: { role: string; twoFactorMethod: string }) =>
        u.role === 'ADMIN' && u.twoFactorMethod === 'TOTP' ? 'TOTP' : 'EMAIL',
      ),
      requiresTotpEnrollment: vi.fn(
        (u: { role: string; twoFactorMethod: string }) =>
          u.role === 'ADMIN' && u.twoFactorMethod !== 'TOTP',
      ),
      issueCode: vi.fn().mockResolvedValue(true),
      issueLoginCode: vi.fn().mockResolvedValue('sent'),
      verify: vi.fn().mockResolvedValue({ status: 'valid', via: 'email' }),
      onAccountUnblocked: vi.fn().mockResolvedValue(undefined),
    } as unknown as TwoFactorService;

    trustedDevices = {
      isTrusted: vi.fn().mockResolvedValue(false),
      trust: vi.fn().mockResolvedValue({
        token: 'trust-token',
        ttlMs: 18 * 60 * 60 * 1000,
      }),
      revokeAll: vi.fn().mockResolvedValue(undefined),
    } as unknown as TrustedDeviceService;

    twoFactorResendRateLimiter = {
      tryAcquire: vi.fn().mockReturnValue(true),
      reset: vi.fn(),
    } as unknown as TwoFactorResendRateLimiter;

    notifier = {
      notify: vi.fn().mockResolvedValue(undefined),
    } as unknown as SecurityNotifier;

    sendPasswordReset.mockReset();
    refuseSession.mockReset();
    const sessions = new SessionService(
      usersService,
      tokenService,
      refreshTokens,
      trustedDevices,
      audit,
    );
    service = new TestAuthService(
      usersService,
      tokenService,
      passwordService,
      new PasswordConfirmationService(usersService, passwordService),
      sessions,
      emailVerification,
      emailResendRateLimiter,
      passwordReset,
      passwordResetRateLimiter,
      loginRecovery,
      loginRecoveryRateLimiter,
      prisma,
      twoFactor,
      trustedDevices,
      twoFactorResendRateLimiter,
      notifier,
    );
  });

  // ============================================
  // login
  // ============================================
  describe('login', () => {
    it('returns user + tokens on valid credentials', async () => {
      // Date figée (seule `Date` est simulée) sur un instant dont la semaine suivante
      // contient un changement d'heure en Europe.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-03-25T12:00:00Z'));
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);

      const result = asSession(
        await service.login({
          email: 'john@example.com',
          password: 'good',
        }),
      );

      expect(result.user.id).toBe('user-1');
      expect(result.user).not.toHaveProperty('password');
      expect(result.token).toBe('jwt-token');
      expect(result.refreshToken).toBe('refresh-token');
      expect(tokenService.sign).toHaveBeenCalledWith({
        sub: 'user-1',
        tokenVersion: 0,
      });
      expect(emailVerification.assertVerified).toHaveBeenCalledWith('user-1');
      expect(prisma.loginAttempt.updateMany).toHaveBeenCalled();
      expect(refreshTokens.create).toHaveBeenCalled();
      // Le refresh token est persisté avec une expiration à 7 jours.
      const [, , expiresAt] = vi.mocked(refreshTokens.create).mock.calls[0];
      // Exactement 7 × 24 h, quel que soit le fuseau de la machine : cette semaine traverse
      // le passage à l'heure d'été (29 mars 2026), où « +7 jours locaux » ne vaut pas 168 h.
      expect(expiresAt.getTime()).toBe(Date.parse('2026-04-01T12:00:00Z'));
    });

    it('throws InvalidCredentialsException when user not found, after an Argon2 check against a dummy hash (same timing)', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        null,
      );
      await expect(
        service.login({ email: 'nope', password: 'x' }),
      ).rejects.toThrow(InvalidCredentialsException);
      expect(passwordService.verify).toHaveBeenCalledWith('hashed-pwd', 'x');
    });

    it('computes the dummy hash only once', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        null,
      );
      await service.login({ email: 'a', password: 'x' }).catch(() => {});
      await service.login({ email: 'b', password: 'y' }).catch(() => {});

      expect(passwordService.hash).toHaveBeenCalledTimes(1);
      expect(passwordService.verify).toHaveBeenCalledTimes(2);
    });

    it('throws LoginRecoveryRequiredException when the account is already isBlocked, without checking the password', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue({
        ...mockUserWithPassword,
        isBlocked: true,
      });

      await expect(
        service.login({ email: 'john@example.com', password: 'x' }),
      ).rejects.toThrow(LoginRecoveryRequiredException);
      expect(passwordService.verify).not.toHaveBeenCalled();
    });

    it('reveals EmailNotVerified only after a correct password, and resets the attempts first', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);
      vi.mocked(emailVerification.assertVerified).mockRejectedValue(
        new EmailNotVerifiedException(),
      );

      await expect(
        service.login({ email: 'john@example.com', password: 'good' }),
      ).rejects.toThrow(EmailNotVerifiedException);
      // Un bon mot de passe sur un compte non vérifié ne doit pas, à la
      // longue, faire basculer le compte en récupération.
      expect(
        vi.mocked(prisma.loginAttempt.updateMany).mock.invocationCallOrder[0],
      ).toBeLessThan(
        vi.mocked(emailVerification.assertVerified).mock
          .invocationCallOrder[0]!,
      );
      expect(refreshTokens.create).not.toHaveBeenCalled();
    });

    it('does not reveal an unverified account to someone without the password', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(emailVerification.assertVerified).mockRejectedValue(
        new EmailNotVerifiedException(),
      );

      await expect(
        service.login({ email: 'john@example.com', password: 'wrong' }),
      ).rejects.toThrow(InvalidCredentialsException);
      expect(emailVerification.assertVerified).not.toHaveBeenCalled();
    });

    it('increments failed attempts on wrong password', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 1,
      } as never);

      await expect(
        service.login({ email: 'john@example.com', password: 'wrong' }),
      ).rejects.toThrow(InvalidCredentialsException);
      expect(prisma.loginAttempt.upsert).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        update: { failedAttempts: { increment: 1 } },
        create: { userId: 'user-1', failedAttempts: 1 },
      });
      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });

    it('answers the last attempt before recovery exactly like an unknown email', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      // LOGIN_RECOVERY_THRESHOLD=3 (.env.test) : 2e échec, juste avant la bascule.
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 2,
      } as never);
      const existing = await service
        .login({ email: 'john@example.com', password: 'wrong' })
        .catch((e: unknown) => e);

      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        null,
      );
      const unknown = await service
        .login({ email: 'nope@example.com', password: 'wrong' })
        .catch((e: unknown) => e);

      expect(existing).toBeInstanceOf(InvalidCredentialsException);
      expect(unknown).toBeInstanceOf(InvalidCredentialsException);
      expect((existing as InvalidCredentialsException).getResponse()).toEqual(
        (unknown as InvalidCredentialsException).getResponse(),
      );
    });

    it('blocks the account and issues a login recovery code once the threshold is reached', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 3,
      } as never);

      await expect(
        service.login({ email: 'john@example.com', password: 'wrong' }),
      ).rejects.toMatchObject({ blockedUserId: 'user-1' });
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'user-1', isBlocked: false },
        data: { isBlocked: true },
      });
      expect(loginRecovery.issueCode).toHaveBeenCalledWith(
        { userId: 'user-1', email: 'john@example.com', firstName: 'John' },
        prisma,
      );
      expect(passwordReset.requestReset).not.toHaveBeenCalled();
    });

    it('does not claim the block when a concurrent request already blocked the account', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 3,
      } as never);
      vi.mocked(prisma.user.updateMany).mockResolvedValue({
        count: 0,
      } as never);

      const error = await service
        .login({ email: 'john@example.com', password: 'wrong' })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(LoginRecoveryRequiredException);
      expect((error as LoginRecoveryRequiredException).blockedUserId).toBe(
        undefined,
      );
      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });

    it('sends a reset link instead when the daily quota of recovery codes is reached', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 3,
      } as never);
      vi.mocked(loginRecovery.issueCode).mockResolvedValue(false);

      await expect(
        service.login({ email: 'john@example.com', password: 'wrong' }),
      ).rejects.toThrow(LoginRecoveryRequiredException);
      expect(passwordReset.requestReset).toHaveBeenCalledWith(
        {
          userId: 'user-1',
          email: 'john@example.com',
          firstName: 'John',
          reason: 'code-quota',
        },
        prisma,
      );
    });

    it('counts the attempt before comparing the password', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);

      await service.login({ email: 'john@example.com', password: 'good' });

      expect(
        vi.mocked(prisma.loginAttempt.upsert).mock.invocationCallOrder[0],
      ).toBeLessThan(
        vi.mocked(passwordService.verify).mock.invocationCallOrder[0]!,
      );
    });

    it('still connects with the right password on the last attempt before the block', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);
      // LOGIN_RECOVERY_THRESHOLD=3 (.env.test) : 3e essai, après deux erreurs.
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 3,
      } as never);

      const result = asSession(
        await service.login({ email: 'john@example.com', password: 'good' }),
      );

      expect(result.user.id).toBe('user-1');
      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });

    it('does not even compare a password beyond the threshold, however right', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 4,
      } as never);

      await expect(
        service.login({ email: 'john@example.com', password: 'good' }),
      ).rejects.toThrow(LoginRecoveryRequiredException);
      expect(passwordService.verify).not.toHaveBeenCalled();
      expect(refreshTokens.create).not.toHaveBeenCalled();
    });

    it('sends a single code when the account was blocked in the meantime', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(prisma.loginAttempt.upsert).mockResolvedValue({
        failedAttempts: 4,
      } as never);
      vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 0 });

      await expect(
        service.login({ email: 'john@example.com', password: 'wrong' }),
      ).rejects.toThrow(LoginRecoveryRequiredException);
      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // signup
  // ============================================
  describe('signup', () => {
    const signupInput = {
      email: 'jane@example.com',
      password: 'pwd',
      firstName: 'Jane',
      lastName: 'Doe',
      gender: Gender.FEMALE,
      birthdate: '1995-06-15',
    };

    it('creates user, userInfos, and delegates token+mail enqueue to EmailVerificationService', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);
      vi.mocked(usersService.createUserTx).mockResolvedValue({
        ...mockUserWithPassword,
        id: 'user-2',
      });

      await service.signup(signupInput);

      expect(passwordService.hash).toHaveBeenCalledWith('pwd');
      expect(prisma.$transaction).toHaveBeenCalled();
      expect(usersService.createUserTx).toHaveBeenCalledWith(
        prisma,
        {
          firstName: 'Jane',
          lastName: 'Doe',
          email: 'jane@example.com',
          role: Role.USER,
          isBlocked: false,
        },
        'hashed-pwd',
      );
      // Le chiffrement de la date et le mois en clair sont couverts par les tests de
      // `UsersService.createUserInfosTx` (nest-users) ; ici : bon appel, même transaction.
      expect(usersService.createUserInfosTx).toHaveBeenCalledWith(prisma, {
        userId: 'user-2',
        gender: Gender.FEMALE,
        birthdate: '1995-06-15',
        rgpdConsent: false,
      });
      expect(emailVerification.issueCode).toHaveBeenCalledWith({
        userId: 'user-2',
        email: 'jane@example.com',
        firstName: 'Jane',
        tx: prisma,
      });
    });

    it('hashes password even when email exists (timing equalization) and skips issueCode', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );

      await service.signup(signupInput);

      expect(passwordService.hash).toHaveBeenCalledWith('pwd');
      expect(usersService.createUserTx).not.toHaveBeenCalled();
      expect(usersService.createUserInfosTx).not.toHaveBeenCalled();
      expect(emailVerification.issueCode).not.toHaveBeenCalled();
    });

    it('silently swallows DuplicateEmailException from race condition', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);
      vi.mocked(usersService.createUserTx).mockRejectedValue(
        new DuplicateEmailException(),
      );

      await expect(service.signup(signupInput)).resolves.toBeUndefined();
      expect(emailVerification.issueCode).not.toHaveBeenCalled();
    });

    it('rethrows other repository errors', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);
      const dbError = new Error('DB down');
      vi.mocked(usersService.createUserTx).mockRejectedValue(dbError);

      await expect(service.signup(signupInput)).rejects.toThrow(dbError);
    });
  });

  // ============================================
  // verifyEmailCode (code à 6 chiffres)
  // ============================================
  describe('verifyEmailCode', () => {
    it('looks the user up by email and delegates the code check to the package', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );

      const result = await service.verifyEmailCode(
        'jane@example.com',
        '123456',
      );

      expect(usersService.findUserByEmail).toHaveBeenCalledWith(
        'jane@example.com',
      );
      expect(emailVerification.verifyCode).toHaveBeenCalledWith({
        userId: mockUserWithPassword.id,
        code: '123456',
      });
      expect(result).toEqual({ userId: 'user-1' });
    });

    it('throws the SAME exception as a wrong code when the email is unknown (anti-enumeration)', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);

      const unknown = await service
        .verifyEmailCode('nobody@example.com', '123456')
        .catch((e: unknown) => e);

      expect(unknown).toBeInstanceOf(InvalidVerificationCodeException);
      expect((unknown as InvalidVerificationCodeException).errorCode).toBe(
        'INVALID_VERIFICATION_CODE',
      );
      // Rien n'est tenté côté package pour un compte inexistant.
      expect(emailVerification.verifyCode).not.toHaveBeenCalled();
    });

    it('lets a wrong-code error from the package through unchanged', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(emailVerification.verifyCode).mockRejectedValue(
        new InvalidVerificationCodeException(),
      );

      await expect(
        service.verifyEmailCode('jane@example.com', '000000'),
      ).rejects.toBeInstanceOf(InvalidVerificationCodeException);
    });
  });

  // ============================================
  // resendVerification (rate-limit + anti-énumération + délégation)
  // ============================================
  describe('resendVerification', () => {
    it('silently no-ops when the rate-limiter throttles', async () => {
      vi.mocked(emailResendRateLimiter.tryAcquire).mockReturnValue(false);

      await service.resendVerification('jane@example.com');

      expect(usersService.findUserByEmail).not.toHaveBeenCalled();
      expect(emailVerification.resendCode).not.toHaveBeenCalled();
    });

    it('silently no-ops when the user is unknown', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);

      await service.resendVerification('unknown@example.com');

      expect(emailVerification.resendCode).not.toHaveBeenCalled();
    });

    it('silently no-ops when the user is already verified', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        emailVerifiedAt: new Date('2026-01-01'),
      } as never);

      await service.resendVerification('john@example.com');

      expect(emailVerification.resendCode).not.toHaveBeenCalled();
    });

    it('does not throw and still delegates when the emailVerifiedAt lookup returns no row (race condition)', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

      await expect(
        service.resendVerification('john@example.com'),
      ).resolves.toBeUndefined();
      expect(emailVerification.resendCode).toHaveBeenCalled();
    });

    it('delegates to EmailVerificationService when the user exists and is not verified', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        emailVerifiedAt: null,
      } as never);

      await service.resendVerification('john@example.com');

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { emailVerifiedAt: true },
      });
      expect(emailVerification.resendCode).toHaveBeenCalledWith({
        userId: 'user-1',
        email: 'john@example.com',
        firstName: 'John',
      });
    });
  });

  // ============================================
  // forgotPassword (rate-limit + anti-énumération + délégation)
  // ============================================
  describe('forgotPassword', () => {
    it('silently no-ops when the rate-limiter throttles', async () => {
      vi.mocked(passwordResetRateLimiter.tryAcquire).mockReturnValue(false);

      await service.forgotPassword('jane@example.com');

      expect(usersService.findUserByEmail).not.toHaveBeenCalled();
      expect(sendPasswordReset).not.toHaveBeenCalled();
    });

    it('silently no-ops when the user is unknown', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);

      await service.forgotPassword('unknown@example.com');

      expect(sendPasswordReset).not.toHaveBeenCalled();
    });

    it('sends the reset mail of the app when the user exists', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );

      await service.forgotPassword('john@example.com');

      expect(sendPasswordReset).toHaveBeenCalledWith({
        userId: 'user-1',
        email: 'john@example.com',
        firstName: 'John',
      });
    });
  });

  // ============================================
  // afterPasswordReset / changePassword
  // ============================================
  describe('afterPasswordReset', () => {
    it('closes every session, forgets trusted devices, resets TOTP failures and warns the holder', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(
        mockUserWithPassword,
      );
      const result = { userId: 'user-1', activatedAdmin: false };

      await expect(service.afterPasswordReset(result)).resolves.toBe(result);

      expect(usersService.incrementTokenVersion).toHaveBeenCalledWith('user-1');
      expect(refreshTokens.revokeAllByUserId).toHaveBeenCalledWith('user-1');
      expect(trustedDevices.revokeAll).toHaveBeenCalledWith('user-1');
      expect(twoFactor.onAccountUnblocked).toHaveBeenCalledWith('user-1');
      expect(notifier.notify).toHaveBeenCalledWith(
        mockUserWithPassword,
        SecurityNoticeKind.PASSWORD_CHANGED,
      );
    });

    it('sends no notice to an admin who has just activated their account', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(
        mockUserWithPassword,
      );

      await service.afterPasswordReset({
        userId: 'user-1',
        activatedAdmin: true,
      });

      expect(refreshTokens.revokeAllByUserId).toHaveBeenCalledWith('user-1');
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('changePassword', () => {
    const change = () =>
      service.changePassword('user-1', 'current', 'NewPassword123!');

    it('replaces the password, closes every session and opens one with the new version', async () => {
      const order: string[] = [];
      vi.mocked(passwordService.verify).mockResolvedValue(true);
      vi.mocked(passwordReset.replacePassword).mockImplementation(async () => {
        order.push('replace');
      });
      vi.mocked(usersService.incrementTokenVersion).mockImplementation(
        async () => {
          order.push('close');
        },
      );
      vi.mocked(usersService.findUserById).mockImplementation(async () => {
        order.push('read');
        return { ...mockUserWithPassword, tokenVersion: 1 };
      });

      const session = await change();

      expect(order).toEqual(['replace', 'close', 'read']);
      expect(passwordService.verify).toHaveBeenCalledWith('hashed', 'current');
      expect(passwordReset.replacePassword).toHaveBeenCalledWith(
        'user-1',
        'hashed-pwd',
      );
      expect(refreshTokens.revokeAllByUserId).toHaveBeenCalledWith('user-1');
      expect(trustedDevices.revokeAll).toHaveBeenCalledWith('user-1');
      expect(tokenService.sign).toHaveBeenCalledWith({
        sub: 'user-1',
        tokenVersion: 1,
      });
      expect(session).toMatchObject({ kind: 'session', token: 'jwt-token' });
      expect(notifier.notify).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'user-1' }),
        SecurityNoticeKind.PASSWORD_CHANGED,
      );
    });

    it('changes nothing when the current password is wrong', async () => {
      vi.mocked(passwordService.verify).mockResolvedValue(false);

      await expect(change()).rejects.toBeInstanceOf(
        InvalidCurrentPasswordException,
      );
      expect(passwordReset.replacePassword).not.toHaveBeenCalled();
      expect(usersService.incrementTokenVersion).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('opens no session when the account disappeared meanwhile', async () => {
      vi.mocked(passwordService.verify).mockResolvedValue(true);
      vi.mocked(usersService.findUserById).mockResolvedValue(null);

      await expect(change()).rejects.toThrow(UserNotFoundException);
      expect(tokenService.sign).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // loginWithCode
  // ============================================
  describe('loginWithCode', () => {
    it('throws InvalidLoginRecoveryCodeException when the email is unknown, without calling verifyCode', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);

      await expect(
        service.loginWithCode('unknown@example.com', '123456'),
      ).rejects.toBeInstanceOf(InvalidLoginRecoveryCodeException);
      expect(loginRecovery.verifyCode).not.toHaveBeenCalled();
    });

    it('propagates the exception from verifyCode on an invalid code', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(loginRecovery.verifyCode).mockRejectedValue(
        new InvalidLoginRecoveryCodeException(),
      );

      await expect(
        service.loginWithCode('john@example.com', 'wrong'),
      ).rejects.toBeInstanceOf(InvalidLoginRecoveryCodeException);
      expect(usersService.incrementTokenVersion).not.toHaveBeenCalled();
    });

    it('resets failed attempts and issues a session on a valid code', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(loginRecovery.verifyCode).mockResolvedValue({
        userId: 'user-1',
      });

      const result = asSession(
        await service.loginWithCode('john@example.com', '123456'),
      );

      expect(loginRecovery.verifyCode).toHaveBeenCalledWith({
        userId: 'user-1',
        otp: '123456',
      });
      expect(prisma.loginAttempt.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { failedAttempts: 0 },
      });
      expect(result.user.id).toBe('user-1');
      expect(result.token).toBe('jwt-token');
      expect(result.refreshToken).toBe('refresh-token');
    });
  });

  // ============================================
  // resendLoginCode (rate-limit + anti-énumération + délégation)
  // ============================================
  describe('resendLoginCode', () => {
    it('silently no-ops when the rate-limiter throttles', async () => {
      vi.mocked(loginRecoveryRateLimiter.tryAcquire).mockReturnValue(false);

      await service.resendLoginCode('jane@example.com');

      expect(usersService.findUserByEmail).not.toHaveBeenCalled();
      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });

    it('silently no-ops when the user is unknown', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);

      await service.resendLoginCode('unknown@example.com');

      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });

    it('silently no-ops when the account is not currently blocked', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(
        mockUserWithPassword,
      );

      await service.resendLoginCode('john@example.com');

      expect(loginRecovery.issueCode).not.toHaveBeenCalled();
    });

    it('delegates to LoginRecoveryService when the account is blocked', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue({
        ...mockUserWithPassword,
        isBlocked: true,
      });

      await service.resendLoginCode('john@example.com');

      expect(loginRecovery.issueCode).toHaveBeenCalledWith(
        { userId: 'user-1', email: 'john@example.com', firstName: 'John' },
        undefined,
      );
      expect(passwordReset.requestReset).not.toHaveBeenCalled();
    });

    it('sends a reset link instead once the daily quota of codes is reached', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue({
        ...mockUserWithPassword,
        isBlocked: true,
      });
      vi.mocked(loginRecovery.issueCode).mockResolvedValue(false);

      await expect(
        service.resendLoginCode('john@example.com'),
      ).resolves.toBeUndefined();

      expect(passwordReset.requestReset).toHaveBeenCalledWith(
        {
          userId: 'user-1',
          email: 'john@example.com',
          firstName: 'John',
          reason: 'code-quota',
        },
        undefined,
      );
    });
  });

  // ============================================
  // logout
  // ============================================
  describe('logout', () => {
    it('increments tokenVersion + revokes refresh tokens', async () => {
      await service.logout('user-1');
      expect(usersService.incrementTokenVersion).toHaveBeenCalledWith('user-1');
      expect(refreshTokens.revokeAllByUserId).toHaveBeenCalledWith('user-1');
    });
  });

  // ============================================
  // getUserProfile
  // ============================================
  describe('getUserProfile', () => {
    it('returns USER profile with userInfos', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(
        mockUserWithPassword,
      );
      vi.mocked(usersService.findUserInfosByUserId).mockResolvedValue({
        userId: 'user-1',
        gender: Gender.MALE,
        birthdate: '1990-05-17',
        rgpdConsent: true,
      });

      const result = await service.getUserProfile('user-1');
      expect(result.userInfos?.gender).toBe(Gender.MALE);
    });

    it('returns ADMIN profile without userInfos', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue({
        ...mockUserWithPassword,
        role: Role.ADMIN,
      });

      const result = await service.getUserProfile('user-1');
      expect(result.userInfos).toBeNull();
      expect(usersService.findUserInfosByUserId).not.toHaveBeenCalled();
    });

    it('throws UserNotFoundException when user not found', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(null);
      await expect(service.getUserProfile('nope')).rejects.toThrow(
        UserNotFoundException,
      );
    });

    it('falls back to no userInfos for a role outside USER/ADMIN (defensive branch)', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue({
        ...mockUserWithPassword,
        role: 'SOMETHING_ELSE' as Role,
      });

      const result = await service.getUserProfile('user-1');

      expect(result.userInfos).toBeNull();
      expect(usersService.findUserInfosByUserId).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // Second facteur
  // ============================================
  describe('two-factor', () => {
    const admin = { ...mockUserWithPassword, role: Role.ADMIN };
    const optedIn = { ...mockUserWithPassword, twoFactorEnabled: true };
    const totpAdmin = { ...admin, twoFactorMethod: 'TOTP' as const };

    const loginAs = (
      user: typeof mockUserWithPassword,
      trustToken?: string,
    ) => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        user,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);
      return service.login(
        { email: 'john@example.com', password: 'good' },
        trustToken,
      );
    };

    describe('login', () => {
      it('opens the session directly when the user has not enabled it', async () => {
        const result = await loginAs(mockUserWithPassword);

        expect(result.kind).toBe('session');
        expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
        expect(trustedDevices.isTrusted).not.toHaveBeenCalled();
      });

      it('sends a code and returns a challenge to a user who enabled it, without opening a session', async () => {
        const result = await loginAs(optedIn, 'device-token');

        expect(result).toEqual({
          kind: 'two-factor',
          challengeToken: 'challenge-token',
          method: 'EMAIL',
          codeDelivery: 'sent',
        });
        expect(trustedDevices.isTrusted).toHaveBeenCalledWith(
          'user-1',
          'device-token',
        );
        expect(twoFactor.issueLoginCode).toHaveBeenCalledWith({
          userId: 'user-1',
          email: 'john@example.com',
          firstName: 'John',
        });
        expect(tokenService.signTwoFactorChallenge).toHaveBeenCalledWith({
          sub: 'user-1',
          tokenVersion: 0,
        });
        expect(tokenService.sign).not.toHaveBeenCalled();
        expect(refreshTokens.create).not.toHaveBeenCalled();
      });

      it('returns a TOTP challenge to an admin, without sending any mail', async () => {
        const result = await loginAs(totpAdmin, 'device-token');

        expect(result).toEqual({
          kind: 'two-factor',
          challengeToken: 'challenge-token',
          method: 'TOTP',
          codeDelivery: undefined,
        });
        expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
        expect(tokenService.sign).not.toHaveBeenCalled();
      });

      it("applies the app's own condition after the password, before any challenge", async () => {
        refuseSession.mockImplementation(() => {
          throw new TotpEnrollmentRequiredException();
        });

        await expect(loginAs(admin, 'device-token')).rejects.toBeInstanceOf(
          TotpEnrollmentRequiredException,
        );
        expect(refuseSession).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'user-1' }),
        );
        expect(trustedDevices.isTrusted).not.toHaveBeenCalled();
        expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
        expect(tokenService.sign).not.toHaveBeenCalled();
      });

      it('opens the session in an app that sets no condition of its own', async () => {
        Object.assign(service, { assertMayOpenSession: undefined });
        vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
          mockUserWithPassword,
        );
        vi.mocked(passwordService.verify).mockResolvedValue(true);

        const result = await service.login({
          email: 'john@example.com',
          password: 'good',
        });

        expect(result.kind).toBe('session');
      });

      it('checks the password before the condition of the app', async () => {
        vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
          admin,
        );
        vi.mocked(passwordService.verify).mockResolvedValue(false);

        await expect(
          service.login({ email: 'john@example.com', password: 'bad' }),
        ).rejects.toBeInstanceOf(InvalidCredentialsException);
      });

      it.each(['already-sent', 'quota-reached'] as const)(
        'tells the client when no new code was sent (%s)',
        async (delivery) => {
          vi.mocked(twoFactor.issueLoginCode).mockResolvedValue(delivery);

          const result = await loginAs(optedIn, 'device-token');

          expect(result).toMatchObject({
            kind: 'two-factor',
            method: 'EMAIL',
            codeDelivery: delivery,
          });
        },
      );

      it('opens the session from a trusted device', async () => {
        vi.mocked(trustedDevices.isTrusted).mockResolvedValue(true);

        const result = await loginAs(totpAdmin, 'device-token');

        expect(result.kind).toBe('session');
        expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
      });

      it('never sends a code before the password is checked', async () => {
        vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
          admin,
        );
        vi.mocked(passwordService.verify).mockResolvedValue(false);

        await expect(
          service.login({ email: 'john@example.com', password: 'bad' }),
        ).rejects.toBeInstanceOf(InvalidCredentialsException);
        expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
      });

      it('never sends a code to an unverified email', async () => {
        vi.mocked(emailVerification.assertVerified).mockRejectedValue(
          new EmailNotVerifiedException(),
        );

        await expect(loginAs(optedIn)).rejects.toBeInstanceOf(
          EmailNotVerifiedException,
        );
        expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
      });
    });

    describe('verifyTwoFactor', () => {
      beforeEach(() => {
        vi.mocked(tokenService.verifyTwoFactorChallenge).mockResolvedValue({
          sub: 'user-1',
          tokenVersion: 0,
        });
        vi.mocked(usersService.findUserById).mockResolvedValue(admin);
      });

      it('checks the code, trusts the device and opens the session', async () => {
        const result = await service.verifyTwoFactor('challenge', '123456');

        expect(twoFactor.verify).toHaveBeenCalledWith(admin, '123456');
        expect(trustedDevices.trust).toHaveBeenCalledWith(admin);
        expect(result).toMatchObject({
          kind: 'session',
          token: 'jwt-token',
          refreshToken: 'refresh-token',
          trustToken: 'trust-token',
          trustTokenTtlMs: 18 * 60 * 60 * 1000,
          via: 'email',
        });
        expect(result.user.id).toBe('user-1');
      });

      it('answers INVALID_TOTP_CODE to a wrong code from the authenticator app', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue(totpAdmin);
        vi.mocked(twoFactor.verify).mockResolvedValue({ status: 'invalid' });

        await expect(
          service.verifyTwoFactor('challenge', '000000'),
        ).rejects.toBeInstanceOf(InvalidTotpCodeException);
        expect(trustedDevices.trust).not.toHaveBeenCalled();
      });

      it('blocks the account and sends a recovery code after too many TOTP failures', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue(totpAdmin);
        vi.mocked(twoFactor.verify).mockResolvedValue({ status: 'locked' });

        await expect(
          service.verifyTwoFactor('challenge', '000000'),
        ).rejects.toBeInstanceOf(LoginRecoveryRequiredException);
        expect(prisma.user.updateMany).toHaveBeenCalledWith({
          where: { id: 'user-1', isBlocked: false },
          data: { isBlocked: true },
        });
        expect(loginRecovery.issueCode).toHaveBeenCalled();
        expect(refreshTokens.create).not.toHaveBeenCalled();
      });

      it('rejects an invalid or expired challenge without checking any code', async () => {
        vi.mocked(tokenService.verifyTwoFactorChallenge).mockRejectedValue(
          new Error('expired'),
        );

        await expect(
          service.verifyTwoFactor('bad', '123456'),
        ).rejects.toBeInstanceOf(InvalidTwoFactorCodeException);
        expect(twoFactor.verify).not.toHaveBeenCalled();
      });

      it('rejects a challenge issued before the sessions were revoked', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue({
          ...admin,
          tokenVersion: 1,
        });

        await expect(
          service.verifyTwoFactor('challenge', '123456'),
        ).rejects.toBeInstanceOf(InvalidTwoFactorCodeException);
        expect(twoFactor.verify).not.toHaveBeenCalled();
      });

      it('rejects a deleted account', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue(null);

        await expect(
          service.verifyTwoFactor('challenge', '123456'),
        ).rejects.toBeInstanceOf(InvalidTwoFactorCodeException);
      });

      it('sends a blocked account back to login recovery', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue({
          ...admin,
          isBlocked: true,
        });

        await expect(
          service.verifyTwoFactor('challenge', '123456'),
        ).rejects.toBeInstanceOf(LoginRecoveryRequiredException);
        expect(twoFactor.verify).not.toHaveBeenCalled();
      });

      it('opens no session and trusts nothing on a wrong code', async () => {
        vi.mocked(twoFactor.verify).mockResolvedValue({ status: 'invalid' });

        await expect(
          service.verifyTwoFactor('challenge', '000000'),
        ).rejects.toBeInstanceOf(InvalidTwoFactorCodeException);
        expect(trustedDevices.trust).not.toHaveBeenCalled();
        expect(refreshTokens.create).not.toHaveBeenCalled();
      });
    });

    describe('resendTwoFactor', () => {
      beforeEach(() => {
        vi.mocked(tokenService.verifyTwoFactorChallenge).mockResolvedValue({
          sub: 'user-1',
          tokenVersion: 0,
        });
        vi.mocked(usersService.findUserById).mockResolvedValue(admin);
      });

      it('sends a new code', async () => {
        await service.resendTwoFactor('challenge');

        expect(twoFactorResendRateLimiter.tryAcquire).toHaveBeenCalledWith(
          'user-1',
        );
        expect(twoFactor.issueCode).toHaveBeenCalledWith({
          userId: 'user-1',
          email: 'john@example.com',
          firstName: 'John',
        });
      });

      it('silently sends nothing when throttled, on a bad challenge, or for a blocked account', async () => {
        vi.mocked(twoFactorResendRateLimiter.tryAcquire).mockReturnValue(false);
        await service.resendTwoFactor('challenge');

        vi.mocked(twoFactorResendRateLimiter.tryAcquire).mockReturnValue(true);
        vi.mocked(usersService.findUserById).mockResolvedValue({
          ...admin,
          isBlocked: true,
        });
        await service.resendTwoFactor('challenge');

        vi.mocked(tokenService.verifyTwoFactorChallenge).mockRejectedValue(
          new Error('bad'),
        );
        await service.resendTwoFactor('bad');

        expect(twoFactor.issueCode).not.toHaveBeenCalled();
      });
    });

    it('refuses to resend for an authenticator app (nothing is emailed)', async () => {
      vi.mocked(tokenService.verifyTwoFactorChallenge).mockResolvedValue({
        sub: 'user-1',
        tokenVersion: 0,
      });
      vi.mocked(usersService.findUserById).mockResolvedValue(totpAdmin);

      await expect(service.resendTwoFactor('challenge')).rejects.toBeInstanceOf(
        TwoFactorResendUnavailableException,
      );
      expect(twoFactor.issueCode).not.toHaveBeenCalled();
    });

    it('sends no email to an admin using an authenticator app', async () => {
      vi.mocked(usersService.findUserByEmailWithPassword).mockResolvedValue(
        totpAdmin,
      );
      vi.mocked(passwordService.verify).mockResolvedValue(true);

      const result = await service.login({
        email: 'john@example.com',
        password: 'good',
      });

      expect(result).toEqual({
        kind: 'two-factor',
        challengeToken: 'challenge-token',
        method: 'TOTP',
        codeDelivery: undefined,
      });
      expect(twoFactor.issueLoginCode).not.toHaveBeenCalled();
    });

    describe('setTwoFactor', () => {
      beforeEach(() => {
        vi.mocked(usersService.findUserById).mockResolvedValue(
          mockUserWithPassword,
        );
      });

      it('enables without asking for the password', async () => {
        await expect(service.setTwoFactor('user-1', true)).resolves.toBe(true);

        expect(passwordService.verify).not.toHaveBeenCalled();
        expect(prisma.user.updateMany).toHaveBeenCalledWith({
          where: { id: 'user-1', twoFactorEnabled: false },
          data: { twoFactorEnabled: true },
        });
        expect(trustedDevices.revokeAll).not.toHaveBeenCalled();
      });

      it('reports no change when already in the requested state', async () => {
        vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 0 });
        await expect(service.setTwoFactor('user-1', true)).resolves.toBe(false);
      });

      it('disables with the right password and revokes trusted devices', async () => {
        vi.mocked(passwordService.verify).mockResolvedValue(true);

        await expect(
          service.setTwoFactor('user-1', false, 'secret'),
        ).resolves.toBe(true);

        expect(passwordService.verify).toHaveBeenCalledWith('hashed', 'secret');
        expect(prisma.user.updateMany).toHaveBeenCalledWith({
          where: { id: 'user-1', twoFactorEnabled: true },
          data: { twoFactorEnabled: false },
        });
        expect(trustedDevices.revokeAll).toHaveBeenCalledWith('user-1');
        expect(notifier.notify).toHaveBeenCalledWith(
          mockUserWithPassword,
          'TWO_FACTOR_DISABLED',
        );
      });

      it('sends no alert when enabling, nor when nothing changed', async () => {
        await service.setTwoFactor('user-1', true);
        vi.mocked(passwordService.verify).mockResolvedValue(true);
        vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 0 });
        await service.setTwoFactor('user-1', false, 'secret');

        expect(notifier.notify).not.toHaveBeenCalled();
      });

      it('refuses to disable with a wrong or missing password', async () => {
        vi.mocked(passwordService.verify).mockResolvedValue(false);

        await expect(
          service.setTwoFactor('user-1', false, 'wrong'),
        ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
        await expect(
          service.setTwoFactor('user-1', false),
        ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
        expect(prisma.user.updateMany).not.toHaveBeenCalled();
      });

      it('refuses a missing password or an account without hash, without comparing anything', async () => {
        vi.mocked(passwordService.verify).mockResolvedValue(true);

        await expect(
          service.setTwoFactor('user-1', false),
        ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
        vi.mocked(usersService.findPasswordHashById).mockResolvedValue(null);
        await expect(
          service.setTwoFactor('user-1', false, 'secret'),
        ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
        expect(passwordService.verify).not.toHaveBeenCalled();
        expect(prisma.user.updateMany).not.toHaveBeenCalled();
      });

      it('refuses to disable for an admin, before checking the password', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue(admin);

        await expect(
          service.setTwoFactor('user-1', false, 'secret'),
        ).rejects.toBeInstanceOf(TwoFactorMandatoryException);
        expect(passwordService.verify).not.toHaveBeenCalled();
        expect(prisma.user.updateMany).not.toHaveBeenCalled();
      });

      it('throws UserNotFoundException for an unknown account', async () => {
        vi.mocked(usersService.findUserById).mockResolvedValue(null);
        await expect(service.setTwoFactor('nope', true)).rejects.toBeInstanceOf(
          UserNotFoundException,
        );
      });
    });

    describe('loginWithCode', () => {
      it('only unblocks an account protected by the second factor', async () => {
        vi.mocked(usersService.findUserByEmail).mockResolvedValue(optedIn);

        const result = await service.loginWithCode(
          'john@example.com',
          '123456',
        );

        expect(result).toEqual({ kind: 'password-login-required' });
        expect(loginRecovery.verifyCode).toHaveBeenCalled();
        expect(prisma.loginAttempt.updateMany).toHaveBeenCalled();
        expect(refreshTokens.create).not.toHaveBeenCalled();
        expect(twoFactor.onAccountUnblocked).toHaveBeenCalledWith('user-1');
      });
    });

    it('exposes the TOTP method and the super admin status', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue({
        ...totpAdmin,
        isSuperAdmin: true,
      });
      const profile = await service.getUserProfile('user-1');
      expect(profile).toMatchObject({
        twoFactorMethod: 'TOTP',
        totpEnrollmentRequired: false,
        isSuperAdmin: true,
      });
      expect(profile).not.toHaveProperty('backupCodesRemaining');
    });

    it('exposes the effective state in the profile', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(admin);
      await expect(service.getUserProfile('user-1')).resolves.toMatchObject({
        twoFactorEnabled: true,
        twoFactorMandatory: true,
        totpEnrollmentRequired: true,
      });

      vi.mocked(usersService.findUserById).mockResolvedValue(
        mockUserWithPassword,
      );
      await expect(service.getUserProfile('user-1')).resolves.toMatchObject({
        twoFactorEnabled: false,
        twoFactorMandatory: false,
        twoFactorMethod: 'EMAIL',
        totpEnrollmentRequired: false,
        isSuperAdmin: false,
      });
    });
  });
});
