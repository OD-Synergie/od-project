import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { AuthController } from './auth.controller';
import { LoginRecoveryRequiredException } from '@od-project/nest-login-recovery';
import {
  ANTI_ENUMERATION_MIN_MS,
  MinDurationInterceptor,
} from '@od-project/nest-common';
import { SessionService } from '@od-project/nest-auth';
import { AuthService } from './auth.service';
import { Gender, Role, User, UserInfos } from '@od-project/nest-users';
import {
  AuditAction,
  type AuditService,
  type LoginTracker,
} from '@od-project/nest-audit';
import type { Request } from 'express';

const auditReq = {
  ip: '203.0.113.7',
  cookies: {},
  headers: {},
} as unknown as Request;
const createAudit = () =>
  ({ record: vi.fn().mockResolvedValue(undefined) }) as unknown as AuditService;

describe('AuthController', () => {
  let controller: AuthController;
  let authService: AuthService;
  let sessions: SessionService;
  let audit: AuditService;
  let loginTracker: LoginTracker;

  const mockUserPublic = {
    id: 'user-1',
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@example.com',
    role: Role.USER,
  };

  const mockUser: User = {
    ...mockUserPublic,
    isBlocked: false,
    tokenVersion: 0,
    twoFactorEnabled: false,
    twoFactorMethod: 'EMAIL' as const,
    isSuperAdmin: false,
  };

  beforeEach(() => {
    authService = {
      signup: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      changePassword: vi.fn(),
      getUserProfile: vi.fn(),
      verifyTwoFactor: vi.fn(),
      resendTwoFactor: vi.fn(),
      setTwoFactor: vi.fn(),
      verifyEmailCode: vi.fn().mockResolvedValue({ userId: 'user-1' }),
      resendVerification: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn().mockResolvedValue({ userId: 'user-1' }),
      loginWithCode: vi.fn(),
      resendLoginCode: vi.fn(),
    } as unknown as AuthService;

    sessions = { refresh: vi.fn() } as unknown as SessionService;

    audit = createAudit();
    loginTracker = {
      recordLogin: vi.fn().mockResolvedValue(undefined),
    } as unknown as LoginTracker;
    controller = new AuthController(authService, sessions, audit, loginTracker);
  });

  // ============================================
  // signup
  // ============================================
  describe('changePassword', () => {
    const dto = { currentPassword: 'Old1!', newPassword: 'New1!' };

    it('returns the tokens of the new session and records it', async () => {
      vi.mocked(authService.changePassword).mockResolvedValue({
        kind: 'session',
        user: mockUser,
        token: 'new-access',
        refreshToken: 'new-refresh',
      } as never);

      await expect(
        controller.changePassword(mockUser, dto, auditReq),
      ).resolves.toEqual({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });
      expect(authService.changePassword).toHaveBeenCalledWith(
        'user-1',
        'Old1!',
        'New1!',
      );
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.PASSWORD_CHANGED,
        actorUserId: 'user-1',
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('records nothing on failure', async () => {
      vi.mocked(authService.changePassword).mockRejectedValue(new Error('no'));

      await expect(
        controller.changePassword(mockUser, dto, auditReq),
      ).rejects.toThrow('no');
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('signup', () => {
    const dto = {
      email: 'jane@example.com',
      password: 'SuperSecret!12',
      firstName: 'Jane',
      lastName: 'Doe',
      gender: 'FEMALE' as const,
      birthdate: '1995-06-15',
    };

    it('forwards the dto to AuthService and returns a generic message', async () => {
      const result = await controller.signup(dto, auditReq);

      expect(authService.signup).toHaveBeenCalledWith({
        email: dto.email,
        password: dto.password,
        firstName: dto.firstName,
        lastName: dto.lastName,
        gender: Gender.FEMALE,
        birthdate: dto.birthdate,
      });
      expect(result).toEqual({
        message:
          'Inscription reçue. Si cette adresse est valide, un code de vérification vient d’être envoyé par email.',
      });
    });

    it('returns the same message when AuthService swallows duplicate (anti-enumeration)', async () => {
      vi.mocked(authService.signup).mockResolvedValue(undefined);

      const result = await controller.signup(dto, auditReq);

      expect(result).toEqual({
        message:
          'Inscription reçue. Si cette adresse est valide, un code de vérification vient d’être envoyé par email.',
      });
    });
  });

  // ============================================
  // login
  // ============================================
  describe('login', () => {
    it('returns user, accessToken and refreshToken in the body', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        kind: 'session',
        user: mockUserPublic,
        token: 'access-jwt',
        refreshToken: 'refresh-jwt',
      });

      const result = await controller.login(
        {
          email: 'john@example.com',
          password: 'SuperSecret!12',
        },
        auditReq,
      );

      expect(authService.login).toHaveBeenCalledWith(
        { email: 'john@example.com', password: 'SuperSecret!12' },
        undefined,
      );
      expect(result).toEqual({
        user: mockUserPublic,
        accessToken: 'access-jwt',
        refreshToken: 'refresh-jwt',
      });
    });

    it('does not leak the password in the response', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        kind: 'session',
        user: mockUserPublic,
        token: 'access-jwt',
        refreshToken: 'refresh-jwt',
      });

      const result = await controller.login(
        {
          email: 'john@example.com',
          password: 'SuperSecret!12',
        },
        auditReq,
      );

      expect('user' in result && result.user).not.toHaveProperty('password');
      expect(JSON.stringify(result)).not.toContain('SuperSecret!12');
    });
  });

  // ============================================
  // refresh
  // ============================================
  describe('refresh', () => {
    it('reads refreshToken from the body and returns the new token pair', async () => {
      vi.mocked(sessions.refresh).mockResolvedValue({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });

      const result = await controller.refresh(
        { refreshToken: 'current-refresh' },
        auditReq,
      );

      expect(sessions.refresh).toHaveBeenCalledWith('current-refresh', {
        ip: '203.0.113.7',
        deviceId: undefined,
      });
      expect(result).toEqual({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      });
    });

    it('propagates UnauthorizedException from the service (invalid/expired/revoked)', async () => {
      vi.mocked(sessions.refresh).mockRejectedValue(
        new UnauthorizedException('Refresh token revoked'),
      );

      await expect(
        controller.refresh({ refreshToken: 'revoked-refresh' }, auditReq),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  // ============================================
  // logout
  // ============================================
  describe('logout', () => {
    it('calls AuthService.logout with the current user id and returns ok', async () => {
      const result = await controller.logout(mockUser, auditReq);

      expect(authService.logout).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({ ok: true });
    });
  });

  // ============================================
  // me
  // ============================================
  describe('me', () => {
    it('returns the user profile from AuthService', async () => {
      const profile = {
        ...mockUserPublic,
        userInfos: null as UserInfos | null,
        twoFactorEnabled: false,
        twoFactorMandatory: false,
        twoFactorMethod: 'EMAIL' as const,
        totpEnrollmentRequired: false,
        isSuperAdmin: false,
      };
      vi.mocked(authService.getUserProfile).mockResolvedValue(profile);

      const result = await controller.me(mockUser);

      expect(authService.getUserProfile).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({ user: profile });
    });
  });

  // ============================================
  // verify-email
  // ============================================
  describe('verifyEmailCode', () => {
    const dto = { email: 'john@example.com', code: '042917' };

    it('forwards email and code to AuthService and returns ok', async () => {
      const result = await controller.verifyEmailCode(dto, auditReq);

      expect(authService.verifyEmailCode).toHaveBeenCalledWith(
        'john@example.com',
        '042917',
      );
      expect(result).toEqual({ ok: true });
    });

    it('records EMAIL_VERIFIED for the verified user, with the device id header', async () => {
      const reqWithDevice = {
        ip: '203.0.113.7',
        headers: { 'x-device-id': 'AbCdEf0123456789_-AbCdEf0123456789' },
      } as unknown as Request;
      vi.mocked(authService.verifyEmailCode).mockResolvedValue({
        userId: 'user-9',
      });

      await controller.verifyEmailCode(dto, reqWithDevice);

      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.EMAIL_VERIFIED,
        actorUserId: 'user-9',
        ip: '203.0.113.7',
        deviceId: 'AbCdEf0123456789_-AbCdEf0123456789',
      });
    });

    it('does not record anything and rethrows when the code is wrong', async () => {
      const error = new Error('invalid code');
      vi.mocked(authService.verifyEmailCode).mockRejectedValue(error);

      await expect(controller.verifyEmailCode(dto, auditReq)).rejects.toBe(
        error,
      );
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // resend-verification
  // ============================================
  describe('resendVerification', () => {
    it('forwards the email to AuthService and returns ok (anti-enumeration)', async () => {
      const result = await controller.resendVerification({
        email: 'john@example.com',
      });

      expect(authService.resendVerification).toHaveBeenCalledWith(
        'john@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  // ============================================
  // forgot-password
  // ============================================
  describe('forgotPassword', () => {
    it('forwards the email to AuthService and returns ok (anti-enumeration)', async () => {
      const result = await controller.forgotPassword(
        {
          email: 'john@example.com',
        },
        auditReq,
      );

      expect(authService.forgotPassword).toHaveBeenCalledWith(
        'john@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  // ============================================
  // reset-password
  // ============================================
  describe('resetPassword', () => {
    it('forwards the email, code and new password to AuthService and returns ok', async () => {
      const result = await controller.resetPassword(
        {
          email: 'john@example.com',
          code: '123456',
          newPassword: 'NewSecret!12',
        },
        auditReq,
      );

      expect(authService.resetPassword).toHaveBeenCalledWith(
        'john@example.com',
        '123456',
        'NewSecret!12',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  // ============================================
  // second facteur
  // ============================================
  describe('second facteur', () => {
    const session = {
      kind: 'session' as const,
      user: mockUserPublic,
      token: 'access-jwt',
      refreshToken: 'refresh-jwt',
    };

    it('login: returns the challenge instead of tokens', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        kind: 'two-factor',
        challengeToken: 'challenge',
        method: 'TOTP',
      });

      const result = await controller.login(
        { email: 'john@example.com', password: 'SuperSecret!12' },
        auditReq,
      );

      expect(result).toEqual({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'TOTP',
      });
      expect(loginTracker.recordLogin).not.toHaveBeenCalled();
    });

    it('login: passes the delivery of the emailed code through', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        kind: 'two-factor',
        challengeToken: 'challenge',
        method: 'EMAIL',
        codeDelivery: 'already-sent',
      });

      const result = await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        auditReq,
      );

      expect(result).toEqual({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'EMAIL',
        codeDelivery: 'already-sent',
      });
    });

    it('login: passes the trust token from the body to the service', async () => {
      vi.mocked(authService.login).mockResolvedValue(session);
      const trustToken = 'a'.repeat(64);

      await controller.login(
        { email: 'john@example.com', password: 'SuperSecret!12', trustToken },
        auditReq,
      );

      expect(authService.login).toHaveBeenCalledWith(
        { email: 'john@example.com', password: 'SuperSecret!12' },
        trustToken,
      );
    });

    it('verifyTwoFactor: returns the session tokens and the trust token in the body', async () => {
      vi.mocked(authService.verifyTwoFactor).mockResolvedValue({
        ...session,
        trustToken: 'trust-token',
        trustTokenTtlMs: 18 * 60 * 60 * 1000,
        via: 'email',
      });

      const result = await controller.verifyTwoFactor(
        { challengeToken: 'challenge', otp: '123456' },
        auditReq,
      );

      expect(authService.verifyTwoFactor).toHaveBeenCalledWith(
        'challenge',
        '123456',
      );
      expect(result).toEqual({
        user: mockUserPublic,
        accessToken: 'access-jwt',
        refreshToken: 'refresh-jwt',
        trustToken: 'trust-token',
      });
      expect(loginTracker.recordLogin).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.LOGIN_SUCCESS }),
      );
    });

    it('verifyTwoFactor: records the failure and rethrows', async () => {
      const error = new Error('bad code');
      vi.mocked(authService.verifyTwoFactor).mockRejectedValue(error);

      await expect(
        controller.verifyTwoFactor(
          { challengeToken: 'challenge', otp: '000000' },
          auditReq,
        ),
      ).rejects.toBe(error);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.TWO_FACTOR_FAILED }),
      );
      expect(loginTracker.recordLogin).not.toHaveBeenCalled();
    });

    it('resendTwoFactor: always answers ok', async () => {
      vi.mocked(authService.resendTwoFactor).mockResolvedValue(undefined);

      await expect(
        controller.resendTwoFactor({ challengeToken: 'challenge' }),
      ).resolves.toEqual({ ok: true });
      expect(authService.resendTwoFactor).toHaveBeenCalledWith('challenge');
    });

    it('setTwoFactor: records an actual change only', async () => {
      vi.mocked(authService.setTwoFactor).mockResolvedValue(true);
      await expect(
        controller.setTwoFactor(
          mockUser,
          { enabled: false, password: 'secret' },
          auditReq,
        ),
      ).resolves.toEqual({ twoFactorEnabled: false });
      expect(authService.setTwoFactor).toHaveBeenCalledWith(
        'user-1',
        false,
        'secret',
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.TWO_FACTOR_DISABLED,
          actorUserId: 'user-1',
          targetUserId: 'user-1',
        }),
      );

      vi.mocked(audit.record).mockClear();
      vi.mocked(authService.setTwoFactor).mockResolvedValue(false);
      await controller.setTwoFactor(mockUser, { enabled: true }, auditReq);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('setTwoFactor: records the activation', async () => {
      vi.mocked(authService.setTwoFactor).mockResolvedValue(true);
      await controller.setTwoFactor(mockUser, { enabled: true }, auditReq);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.TWO_FACTOR_ENABLED }),
      );
    });

    it('loginWithCode: only unblocks an account protected by the second factor', async () => {
      vi.mocked(authService.loginWithCode).mockResolvedValue({
        kind: 'password-login-required',
      });

      const result = await controller.loginWithCode(
        { email: 'john@example.com', otp: '123456' },
        auditReq,
      );

      expect(result).toEqual({ passwordLoginRequired: true });
      expect(loginTracker.recordLogin).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // login-with-code
  // ============================================
  describe('audit of blocking and recovery failures', () => {
    it('records ACCOUNT_BLOCKED when the login blocks the account', async () => {
      vi.mocked(authService.login).mockRejectedValue(
        new LoginRecoveryRequiredException('user-9'),
      );

      await expect(
        controller.login(
          { email: 'bob@example.com', password: 'wrong' } as never,
          auditReq,
        ),
      ).rejects.toBeInstanceOf(LoginRecoveryRequiredException);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.LOGIN_FAILED }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.ACCOUNT_BLOCKED,
          targetUserId: 'user-9',
          ip: '203.0.113.7',
        }),
      );
    });

    it('does not record ACCOUNT_BLOCKED for an account already blocked', async () => {
      vi.mocked(authService.login).mockRejectedValue(
        new LoginRecoveryRequiredException(),
      );

      await expect(
        controller.login(
          { email: 'bob@example.com', password: 'any' } as never,
          auditReq,
        ),
      ).rejects.toBeInstanceOf(LoginRecoveryRequiredException);
      expect(audit.record).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.ACCOUNT_BLOCKED }),
      );
    });

    it('records ACCOUNT_BLOCKED when too many TOTP failures block the account', async () => {
      vi.mocked(authService.verifyTwoFactor).mockRejectedValue(
        new LoginRecoveryRequiredException('user-9'),
      );

      await expect(
        controller.verifyTwoFactor(
          { challengeToken: 'challenge', otp: '000000' } as never,
          auditReq,
        ),
      ).rejects.toBeInstanceOf(LoginRecoveryRequiredException);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.ACCOUNT_BLOCKED,
          targetUserId: 'user-9',
        }),
      );
    });

    it('records LOGIN_RECOVERY_FAILED on a wrong recovery code', async () => {
      const error = new Error('bad code');
      vi.mocked(authService.loginWithCode).mockRejectedValue(error);

      await expect(
        controller.loginWithCode(
          { email: 'bob@example.com', otp: '000000' } as never,
          auditReq,
        ),
      ).rejects.toBe(error);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.LOGIN_RECOVERY_FAILED,
          ip: '203.0.113.7',
        }),
      );
    });
  });

  describe('loginWithCode', () => {
    it('returns user, accessToken and refreshToken in the body', async () => {
      vi.mocked(authService.loginWithCode).mockResolvedValue({
        kind: 'session',
        user: mockUserPublic,
        token: 'access-jwt',
        refreshToken: 'refresh-jwt',
      });

      const result = await controller.loginWithCode(
        {
          email: 'john@example.com',
          otp: '123456',
        },
        auditReq,
      );

      expect(authService.loginWithCode).toHaveBeenCalledWith(
        'john@example.com',
        '123456',
      );
      expect(result).toEqual({
        user: mockUserPublic,
        accessToken: 'access-jwt',
        refreshToken: 'refresh-jwt',
      });
    });
  });

  // ============================================
  // resend-login-code
  // ============================================
  describe('resendLoginCode', () => {
    it('forwards the email to AuthService and returns ok (anti-enumeration)', async () => {
      const result = await controller.resendLoginCode(
        {
          email: 'john@example.com',
        },
        auditReq,
      );

      expect(authService.resendLoginCode).toHaveBeenCalledWith(
        'john@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('audit trail', () => {
    const device = 'AbCdEf0123456789_-AbCdEf0123456789';
    const reqWithDevice = {
      ip: '203.0.113.7',
      headers: { 'x-device-id': device },
    } as unknown as Request;

    beforeEach(() => {
      vi.mocked(authService.login).mockResolvedValue({
        user: mockUser,
        token: 't',
        refreshToken: 'r',
      } as never);
    });

    it('records SIGNUP with ip and no actor (anti-enumeration)', async () => {
      await controller.signup({ gender: 'MALE' } as never, auditReq);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.SIGNUP,
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('records LOGIN_SUCCESS with actor, ip and the X-Device-Id header', async () => {
      await controller.login({ email: 'a', password: 'b' }, reqWithDevice);
      expect(loginTracker.recordLogin).toHaveBeenCalledWith({
        action: AuditAction.LOGIN_SUCCESS,
        user: mockUser,
        ip: '203.0.113.7',
        deviceId: device,
      });
    });

    it('ignores a malformed X-Device-Id header', async () => {
      const bad = {
        ip: '1.2.3.4',
        headers: { 'x-device-id': 'x' },
      } as unknown as Request;
      await controller.login({ email: 'a', password: 'b' }, bad);
      expect(loginTracker.recordLogin).toHaveBeenCalledWith(
        expect.objectContaining({ deviceId: undefined }),
      );
    });

    it('records LOGIN_FAILED (no actor) and rethrows when login fails', async () => {
      const error = new UnauthorizedException('bad credentials');
      vi.mocked(authService.login).mockRejectedValue(error);

      await expect(
        controller.login({ email: 'a', password: 'b' }, reqWithDevice),
      ).rejects.toBe(error);

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.LOGIN_FAILED,
        ip: '203.0.113.7',
        deviceId: device,
      });
      expect(loginTracker.recordLogin).not.toHaveBeenCalled();
    });

    it('records LOGOUT with the actor', async () => {
      await controller.logout(mockUser, reqWithDevice);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.LOGOUT,
        actorUserId: 'user-1',
        ip: '203.0.113.7',
        deviceId: device,
      });
    });

    it('records PASSWORD_RESET_REQUESTED without any actor', async () => {
      await controller.forgotPassword({ email: 'a@b.c' }, auditReq);
      const entry = vi.mocked(audit.record).mock.calls[0][0];
      expect(entry.action).toBe(AuditAction.PASSWORD_RESET_REQUESTED);
      expect(entry).not.toHaveProperty('actorUserId');
    });

    it('records PASSWORD_RESET with the user whose password changed', async () => {
      vi.mocked(authService.resetPassword).mockResolvedValue({
        userId: 'user-7',
      } as never);
      await controller.resetPassword(
        {
          email: 'john@example.com',
          code: '123456',
          newPassword: 'NewSecret!12',
        },
        auditReq,
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.PASSWORD_RESET,
          actorUserId: 'user-7',
        }),
      );
    });

    it('records ADMIN_ACTIVATED when the reset activates a pending admin', async () => {
      vi.mocked(authService.resetPassword).mockResolvedValue({
        userId: 'user-7',
        activatedAdmin: true,
      });
      await controller.resetPassword(
        {
          email: 'john@example.com',
          code: '123456',
          newPassword: 'NewSecret!12',
        },
        auditReq,
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.ADMIN_ACTIVATED,
          actorUserId: 'user-7',
        }),
      );
    });

    it('records LOGIN_RECOVERY_SUCCESS with actor and device header', async () => {
      vi.mocked(authService.loginWithCode).mockResolvedValue({
        user: mockUser,
        token: 't',
        refreshToken: 'r',
      } as never);
      await controller.loginWithCode(
        { email: 'a@b.c', otp: '123456' },
        reqWithDevice,
      );
      expect(loginTracker.recordLogin).toHaveBeenCalledWith({
        action: AuditAction.LOGIN_RECOVERY_SUCCESS,
        user: mockUser,
        ip: '203.0.113.7',
        deviceId: device,
      });
    });

    it('records LOGIN_RECOVERY_CODE_REQUESTED without any actor', async () => {
      await controller.resendLoginCode({ email: 'a@b.c' }, auditReq);
      const entry = vi.mocked(audit.record).mock.calls[0][0];
      expect(entry.action).toBe(AuditAction.LOGIN_RECOVERY_CODE_REQUESTED);
      expect(entry).not.toHaveProperty('actorUserId');
    });
  });
});

describe('AuthController — temps de réponse égalisé (anti-énumération)', () => {
  const interceptorsOf = (method: keyof AuthController): unknown[] =>
    Reflect.getMetadata(
      INTERCEPTORS_METADATA,
      AuthController.prototype[method],
    ) ?? [];

  it.each([
    'signup',
    'login',
    'verifyEmailCode',
    'resendVerification',
    'forgotPassword',
    'resetPassword',
    'loginWithCode',
    'resendLoginCode',
    'verifyTwoFactor',
    'resendTwoFactor',
  ] as const)(
    '%s answers no faster than the anti-enumeration floor',
    (method) => {
      const interceptor = interceptorsOf(method).find(
        (i): i is MinDurationInterceptor => i instanceof MinDurationInterceptor,
      );
      expect(interceptor).toBeDefined();
      expect(interceptor).toMatchObject({ minMs: ANTI_ENUMERATION_MIN_MS });
    },
  );

  it.each([
    'logout',
    'refresh',
    'me',
    'setTwoFactor',
    'changePassword',
  ] as const)(
    '%s (authenticated, no email lookup) is not slowed down',
    (method) => {
      expect(interceptorsOf(method)).toHaveLength(0);
    },
  );
});
