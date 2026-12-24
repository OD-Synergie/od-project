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
import { AuthService } from '@features/auth/auth.service';
import { AdminInvitationService } from '@features/auth/services/admin-invitation.service';
import { TotpEnrollmentService } from '@features/auth/services/totp-enrollment.service';
import { Role, Gender } from '@od-project/nest-users';
import type { Response, Request } from 'express';

const mockUser = {
  id: 'user-1',
  firstName: 'Bob',
  lastName: 'User',
  email: 'bob@example.com',
  role: Role.USER,
  isBlocked: false,
  tokenVersion: 0,
  twoFactorEnabled: false,
  twoFactorMethod: 'EMAIL' as const,
  isSuperAdmin: false,
};

function createResponse() {
  return {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
  } as unknown as Response;
}
import {
  AuditAction,
  type AuditService,
  type LoginTracker,
} from '@od-project/nest-audit';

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
  let totpEnrollment: TotpEnrollmentService;
  let adminInvitation: AdminInvitationService;
  let audit: AuditService;
  let loginTracker: LoginTracker;

  beforeEach(() => {
    authService = {
      signup: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      changePassword: vi.fn(),
      verifyEmailCode: vi.fn().mockResolvedValue({ userId: 'user-1' }),
      resendVerification: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
      loginWithCode: vi.fn(),
      resendLoginCode: vi.fn(),
      getUserProfile: vi.fn(),
      verifyTwoFactor: vi.fn(),
      resendTwoFactor: vi.fn(),
      setTwoFactor: vi.fn(),
    } as unknown as AuthService;

    sessions = { refresh: vi.fn() } as unknown as SessionService;
    totpEnrollment = {
      startEnrollment: vi.fn(),
      confirmEnrollment: vi.fn(),
      startReplacement: vi.fn(),
      confirmReplacement: vi.fn(),
    } as unknown as TotpEnrollmentService;
    adminInvitation = {
      verifyCode: vi.fn().mockResolvedValue({ resetToken: 'reset-token' }),
      resendCode: vi.fn().mockResolvedValue(undefined),
    } as unknown as AdminInvitationService;

    audit = createAudit();
    loginTracker = {
      recordLogin: vi.fn().mockResolvedValue(undefined),
    } as unknown as LoginTracker;
    controller = new AuthController(
      authService,
      sessions,
      totpEnrollment,
      adminInvitation,
      audit,
      loginTracker,
    );
  });

  describe('changePassword', () => {
    const dto = { currentPassword: 'Old1!', newPassword: 'New1!' };

    it('opens the new session, clears the trust cookie and records it', async () => {
      vi.mocked(authService.changePassword).mockResolvedValue({
        kind: 'session',
        user: mockUser,
        token: 'new-access',
        refreshToken: 'new-refresh',
      } as never);
      const res = createResponse();

      const result = await controller.changePassword(
        mockUser,
        dto,
        auditReq,
        res,
      );

      expect(authService.changePassword).toHaveBeenCalledWith(
        'user-1',
        'Old1!',
        'New1!',
      );
      expect(res.cookie).toHaveBeenCalledWith(
        '__session',
        'new-access',
        expect.any(Object),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        '__refresh',
        'new-refresh',
        expect.any(Object),
      );
      expect(res.clearCookie).toHaveBeenCalledWith(
        '__2fa-trust',
        expect.any(Object),
      );
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.PASSWORD_CHANGED,
        actorUserId: 'user-1',
        ip: '203.0.113.7',
        deviceId: undefined,
      });
      expect(result).toEqual({ ok: true });
    });

    it('sets no cookie and records nothing on failure', async () => {
      vi.mocked(authService.changePassword).mockRejectedValue(new Error('no'));
      const res = createResponse();

      await expect(
        controller.changePassword(mockUser, dto, auditReq, res),
      ).rejects.toThrow('no');
      expect(res.cookie).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('signup', () => {
    it('maps the dto to the service call and returns the success message', async () => {
      vi.mocked(authService.signup).mockResolvedValue(undefined as never);

      const result = await controller.signup(
        {
          email: 'bob@example.com',
          password: 'Password123!',
          firstName: 'Bob',
          lastName: 'User',
          gender: Gender.MALE,
          birthdate: '1990-05-17',
        } as never,
        auditReq,
      );

      expect(authService.signup).toHaveBeenCalledWith({
        email: 'bob@example.com',
        password: 'Password123!',
        firstName: 'Bob',
        lastName: 'User',
        gender: Gender.MALE,
        birthdate: '1990-05-17',
      });
      expect(result).toEqual({
        message:
          'Inscription reçue. Si cette adresse est valide, un code de vérification vient d’être envoyé par email.',
      });
    });
  });

  describe('login', () => {
    it('sets the access + refresh cookies and returns the user', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        user: mockUser,
        token: 'access-token',
        refreshToken: 'refresh-token',
      } as never);
      const res = createResponse();

      const result = await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        auditReq,
        res,
      );

      // Options complètes asserties : un mutant sur secure/httpOnly/sameSite/
      // maxAge/path est tué (régression de sécu cookie attrapée).
      expect(res.cookie).toHaveBeenCalledWith('__session', 'access-token', {
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        path: '/',
        domain: 'localhost', // COOKIE_DOMAIN dans .env.test
        maxAge: 1000 * 60 * 15,
      });
      expect(res.cookie).toHaveBeenCalledWith('__refresh', 'refresh-token', {
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        path: '/api/auth',
        domain: 'localhost',
        maxAge: 1000 * 60 * 60 * 24 * 7,
      });
      expect(result).toEqual({ user: mockUser });
    });

    it('honors COOKIE_DOMAIN when set', async () => {
      vi.stubEnv('COOKIE_DOMAIN', '.example.com');
      vi.mocked(authService.login).mockResolvedValue({
        user: mockUser,
        token: 'access-token',
        refreshToken: 'refresh-token',
      } as never);
      const res = createResponse();

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        auditReq,
        res,
      );

      expect(res.cookie).toHaveBeenCalledWith(
        '__session',
        'access-token',
        expect.objectContaining({ domain: '.example.com' }),
      );
      vi.unstubAllEnvs();
    });

    it('omits the domain when COOKIE_DOMAIN is unset', async () => {
      vi.stubEnv('COOKIE_DOMAIN', undefined);
      vi.mocked(authService.login).mockResolvedValue({
        user: mockUser,
        token: 'access-token',
        refreshToken: 'refresh-token',
      } as never);
      const res = createResponse();

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        auditReq,
        res,
      );

      expect(res.cookie).toHaveBeenCalledWith(
        '__session',
        'access-token',
        expect.objectContaining({ domain: undefined }),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        '__refresh',
        'refresh-token',
        expect.objectContaining({ domain: undefined }),
      );
      vi.unstubAllEnvs();
    });
  });

  describe('logout', () => {
    it('logs out the user and clears both cookies', async () => {
      vi.mocked(authService.logout).mockResolvedValue(undefined as never);
      const res = createResponse();

      const result = await controller.logout(mockUser, auditReq, res);

      expect(authService.logout).toHaveBeenCalledWith('user-1');
      expect(res.clearCookie).toHaveBeenCalledWith(
        '__session',
        expect.objectContaining({ path: '/' }),
      );
      expect(res.clearCookie).toHaveBeenCalledWith(
        '__refresh',
        expect.objectContaining({ path: '/api/auth' }),
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('refresh', () => {
    it('throws when no refresh token cookie is present', async () => {
      // req.cookies absent : l'optional chaining `req.cookies?.['__refresh']`
      // doit court-circuiter en UnauthorizedException (sans `?.` → TypeError,
      // mutant tué car ce n'est plus une UnauthorizedException).
      const req = {} as unknown as Request;
      const res = createResponse();

      await expect(controller.refresh(req, res)).rejects.toThrow(
        new UnauthorizedException('No refresh token'),
      );
      expect(sessions.refresh).not.toHaveBeenCalled();
    });

    it('rotates the tokens and sets new cookies', async () => {
      vi.mocked(sessions.refresh).mockResolvedValue({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
      } as never);
      const req = {
        cookies: { __refresh: 'old-refresh' },
      } as unknown as Request;
      const res = createResponse();

      const result = await controller.refresh(req, res);

      expect(sessions.refresh).toHaveBeenCalledWith('old-refresh', {
        ip: req.ip,
        deviceId: undefined,
      });
      expect(res.cookie).toHaveBeenCalledWith(
        '__session',
        'new-access',
        expect.any(Object),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        '__refresh',
        'new-refresh',
        expect.any(Object),
      );
      expect(result).toEqual({ ok: true });
    });
  });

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

    it('records EMAIL_VERIFIED for the verified user, with the device cookie', async () => {
      const reqWithDevice = {
        ip: '203.0.113.7',
        cookies: { __device: 'c'.repeat(64) },
      } as unknown as Request;
      vi.mocked(authService.verifyEmailCode).mockResolvedValue({
        userId: 'user-9',
      });

      await controller.verifyEmailCode(dto, reqWithDevice);

      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.EMAIL_VERIFIED,
        actorUserId: 'user-9',
        ip: '203.0.113.7',
        deviceId: 'c'.repeat(64),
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

  describe('resendVerification', () => {
    it('delegates to the service and returns ok', async () => {
      vi.mocked(authService.resendVerification).mockResolvedValue(
        undefined as never,
      );

      const result = await controller.resendVerification({
        email: 'bob@example.com',
      } as never);

      expect(authService.resendVerification).toHaveBeenCalledWith(
        'bob@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('admin invitation', () => {
    it('exchanges the code for the single-use reset token', async () => {
      const result = await controller.verifyAdminInvitationCode({
        email: 'alice@example.com',
        code: '123456',
      } as never);

      expect(adminInvitation.verifyCode).toHaveBeenCalledWith(
        'alice@example.com',
        '123456',
      );
      expect(result).toEqual({ resetToken: 'reset-token' });
    });

    it('resends the code and always answers ok', async () => {
      const result = await controller.resendAdminInvitationCode({
        email: 'alice@example.com',
      } as never);

      expect(adminInvitation.resendCode).toHaveBeenCalledWith(
        'alice@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('forgotPassword', () => {
    it('delegates to the service and returns ok', async () => {
      vi.mocked(authService.forgotPassword).mockResolvedValue(
        undefined as never,
      );

      const result = await controller.forgotPassword(
        {
          email: 'bob@example.com',
        } as never,
        auditReq,
      );

      expect(authService.forgotPassword).toHaveBeenCalledWith(
        'bob@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('resetPassword', () => {
    it('delegates to the service and returns ok', async () => {
      vi.mocked(authService.resetPassword).mockResolvedValue({
        userId: 'user-1',
      } as never);

      const result = await controller.resetPassword(
        {
          token: 'tok',
          newPassword: 'NewPassword123!',
        } as never,
        auditReq,
      );

      expect(authService.resetPassword).toHaveBeenCalledWith(
        'tok',
        'NewPassword123!',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('audit of blocking and recovery failures', () => {
    it('records ACCOUNT_BLOCKED when the login blocks the account', async () => {
      vi.mocked(authService.login).mockRejectedValue(
        new LoginRecoveryRequiredException('user-9'),
      );

      await expect(
        controller.login(
          { email: 'bob@example.com', password: 'wrong' } as never,
          auditReq,
          createResponse(),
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
          createResponse(),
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
          createResponse(),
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
          createResponse(),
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
    it('sets the access + refresh cookies and returns the user', async () => {
      vi.mocked(authService.loginWithCode).mockResolvedValue({
        user: mockUser,
        token: 'access-token',
        refreshToken: 'refresh-token',
      } as never);
      const res = createResponse();

      const result = await controller.loginWithCode(
        { email: 'bob@example.com', otp: '123456' } as never,
        auditReq,
        res,
      );

      expect(authService.loginWithCode).toHaveBeenCalledWith(
        'bob@example.com',
        '123456',
      );
      expect(res.cookie).toHaveBeenCalledWith(
        '__session',
        'access-token',
        expect.any(Object),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        '__refresh',
        'refresh-token',
        expect.any(Object),
      );
      expect(result).toEqual({ user: mockUser });
    });
  });

  describe('second facteur', () => {
    const session = {
      kind: 'session',
      user: mockUser,
      token: 'access-token',
      refreshToken: 'refresh-token',
    };
    const trustReq = (cookies: Record<string, string>) =>
      ({ ...auditReq, cookies }) as unknown as Request;

    it('login: returns the challenge without setting any session cookie', async () => {
      vi.mocked(authService.login).mockResolvedValue({
        kind: 'two-factor',
        challengeToken: 'challenge',
        method: 'TOTP',
      });
      const res = createResponse();

      const result = await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        auditReq,
        res,
      );

      expect(result).toEqual({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'TOTP',
      });
      expect(res.cookie).not.toHaveBeenCalled();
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
        createResponse(),
      );

      expect(result).toEqual({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'EMAIL',
        codeDelivery: 'already-sent',
      });
    });

    it('login: passes a well-formed trust cookie to the service, ignores a malformed one', async () => {
      vi.mocked(authService.login).mockResolvedValue(session as never);
      const token = 'a'.repeat(64);

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        trustReq({ '__2fa-trust': token }),
        createResponse(),
      );
      expect(authService.login).toHaveBeenLastCalledWith(
        { email: 'bob@example.com', password: 'pwd' },
        token,
      );

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        trustReq({ '__2fa-trust': 'not-a-token' }),
        createResponse(),
      );
      expect(authService.login).toHaveBeenLastCalledWith(
        { email: 'bob@example.com', password: 'pwd' },
        undefined,
      );
    });

    it.each([
      ['text before a valid token', `x${'a'.repeat(64)}`],
      ['text after a valid token', `${'a'.repeat(64)}x`],
    ])('login: ignores a trust cookie with %s', async (_label, forged) => {
      vi.mocked(authService.login).mockResolvedValue(session as never);

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        trustReq({ '__2fa-trust': forged }),
        createResponse(),
      );
      expect(authService.login).toHaveBeenLastCalledWith(
        { email: 'bob@example.com', password: 'pwd' },
        undefined,
      );
    });

    it('login: ignores a trust cookie that is not text, even if it reads as a token', async () => {
      vi.mocked(authService.login).mockResolvedValue(session as never);

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        trustReq({ '__2fa-trust': ['a'.repeat(64)] as unknown as string }),
        createResponse(),
      );
      expect(authService.login).toHaveBeenLastCalledWith(
        { email: 'bob@example.com', password: 'pwd' },
        undefined,
      );
    });

    it('login: works for a request without any cookie object', async () => {
      vi.mocked(authService.login).mockResolvedValue(session as never);

      await controller.login(
        { email: 'bob@example.com', password: 'pwd' } as never,
        { ...auditReq, cookies: undefined } as unknown as Request,
        createResponse(),
      );
      expect(authService.login).toHaveBeenLastCalledWith(
        { email: 'bob@example.com', password: 'pwd' },
        undefined,
      );
    });

    it('verifyTwoFactor: sets the session cookies and the trust cookie, then records the login', async () => {
      vi.mocked(authService.verifyTwoFactor).mockResolvedValue({
        ...session,
        trustToken: 'trust-token',
        trustTokenTtlMs: 18 * 60 * 60 * 1000,
        via: 'email',
      } as never);
      const res = createResponse();

      const result = await controller.verifyTwoFactor(
        { challengeToken: 'challenge', otp: '123456' } as never,
        auditReq,
        res,
      );

      expect(authService.verifyTwoFactor).toHaveBeenCalledWith(
        'challenge',
        '123456',
      );
      expect(res.cookie).toHaveBeenCalledWith('__2fa-trust', 'trust-token', {
        httpOnly: true,
        sameSite: 'strict',
        secure: true,
        path: '/api/auth/login',
        domain: 'localhost',
        maxAge: 18 * 60 * 60 * 1000,
      });
      expect(res.cookie).toHaveBeenCalledWith(
        '__session',
        'access-token',
        expect.any(Object),
      );
      expect(loginTracker.recordLogin).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.LOGIN_SUCCESS }),
      );
      expect(result).toEqual({ user: mockUser });
    });

    it('verifyTwoFactor: records the failure and rethrows', async () => {
      const error = new Error('bad code');
      vi.mocked(authService.verifyTwoFactor).mockRejectedValue(error);
      const res = createResponse();

      await expect(
        controller.verifyTwoFactor(
          { challengeToken: 'challenge', otp: '000000' } as never,
          auditReq,
          res,
        ),
      ).rejects.toBe(error);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.TWO_FACTOR_FAILED,
          ip: '203.0.113.7',
        }),
      );
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it('resendTwoFactor: always answers ok', async () => {
      vi.mocked(authService.resendTwoFactor).mockResolvedValue(undefined);

      await expect(
        controller.resendTwoFactor({ challengeToken: 'challenge' } as never),
      ).resolves.toEqual({ ok: true });
      expect(authService.resendTwoFactor).toHaveBeenCalledWith('challenge');
    });

    it('setTwoFactor: enables and records it', async () => {
      vi.mocked(authService.setTwoFactor).mockResolvedValue(true);
      const res = createResponse();

      const result = await controller.setTwoFactor(
        mockUser,
        { enabled: true } as never,
        auditReq,
        res,
      );

      expect(authService.setTwoFactor).toHaveBeenCalledWith(
        'user-1',
        true,
        undefined,
      );
      expect(result).toEqual({ twoFactorEnabled: true });
      expect(res.clearCookie).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.TWO_FACTOR_ENABLED,
          actorUserId: 'user-1',
          targetUserId: 'user-1',
        }),
      );
    });

    it('setTwoFactor: disabling clears the trust cookie and records it', async () => {
      vi.mocked(authService.setTwoFactor).mockResolvedValue(true);
      const res = createResponse();

      await controller.setTwoFactor(
        mockUser,
        { enabled: false, password: 'secret' } as never,
        auditReq,
        res,
      );

      expect(authService.setTwoFactor).toHaveBeenCalledWith(
        'user-1',
        false,
        'secret',
      );
      expect(res.clearCookie).toHaveBeenCalledWith(
        '__2fa-trust',
        expect.objectContaining({ path: '/api/auth/login' }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.TWO_FACTOR_DISABLED }),
      );
    });

    it('setTwoFactor: records nothing when nothing changed', async () => {
      vi.mocked(authService.setTwoFactor).mockResolvedValue(false);

      await controller.setTwoFactor(
        mockUser,
        { enabled: true } as never,
        auditReq,
        createResponse(),
      );

      expect(audit.record).not.toHaveBeenCalled();
    });

    it('startTotpEnrollment: returns the secret and the otpauth URI', async () => {
      vi.mocked(totpEnrollment.startEnrollment).mockResolvedValue({
        secret: 'SECRET',
        otpauthUri: 'otpauth://totp/x',
      });

      await expect(
        controller.startTotpEnrollment(mockUser, { password: 'secret' }),
      ).resolves.toEqual({ secret: 'SECRET', otpauthUri: 'otpauth://totp/x' });
      expect(totpEnrollment.startEnrollment).toHaveBeenCalledWith(
        'user-1',
        'secret',
      );
    });

    it('confirmTotpEnrollment: switches to TOTP, clears the trust cookie and records it', async () => {
      vi.mocked(totpEnrollment.confirmEnrollment).mockResolvedValue(undefined);
      const res = createResponse();

      const result = await controller.confirmTotpEnrollment(
        mockUser,
        { otp: '123456' },
        auditReq,
        res,
      );

      expect(result).toEqual({ twoFactorMethod: 'TOTP' });
      expect(totpEnrollment.confirmEnrollment).toHaveBeenCalledWith(
        'user-1',
        '123456',
      );
      expect(res.clearCookie).toHaveBeenCalledWith(
        '__2fa-trust',
        expect.objectContaining({ path: '/api/auth/login' }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.TOTP_ENABLED,
          actorUserId: 'user-1',
          targetUserId: 'user-1',
          ip: '203.0.113.7',
        }),
      );
    });

    it('confirmTotpEnrollment: records nothing on failure', async () => {
      vi.mocked(totpEnrollment.confirmEnrollment).mockRejectedValue(
        new Error('bad code'),
      );
      const res = createResponse();

      await expect(
        controller.confirmTotpEnrollment(
          mockUser,
          { otp: '000000' },
          auditReq,
          res,
        ),
      ).rejects.toThrow('bad code');
      expect(audit.record).not.toHaveBeenCalled();
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('startTotpReplacement: returns the new secret', async () => {
      vi.mocked(totpEnrollment.startReplacement).mockResolvedValue({
        secret: 'NEW',
        otpauthUri: 'otpauth://totp/new',
      });

      await expect(
        controller.startTotpReplacement(mockUser, {
          password: 'secret',
          otp: '123456',
        }),
      ).resolves.toEqual({ secret: 'NEW', otpauthUri: 'otpauth://totp/new' });
      expect(totpEnrollment.startReplacement).toHaveBeenCalledWith(
        'user-1',
        'secret',
        '123456',
      );
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('confirmTotpReplacement: clears the trust cookie and records the replacement', async () => {
      vi.mocked(totpEnrollment.confirmReplacement).mockResolvedValue(undefined);
      const res = createResponse();

      const result = await controller.confirmTotpReplacement(
        mockUser,
        { otp: '654321' },
        auditReq,
        res,
      );

      expect(result).toEqual({ twoFactorMethod: 'TOTP' });
      expect(totpEnrollment.confirmReplacement).toHaveBeenCalledWith(
        'user-1',
        '654321',
      );
      expect(res.clearCookie).toHaveBeenCalledWith(
        '__2fa-trust',
        expect.objectContaining({ path: '/api/auth/login' }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.TOTP_REPLACED,
          actorUserId: 'user-1',
          targetUserId: 'user-1',
          ip: '203.0.113.7',
        }),
      );
    });

    it('confirmTotpReplacement: records nothing on failure', async () => {
      vi.mocked(totpEnrollment.confirmReplacement).mockRejectedValue(
        new Error('bad code'),
      );
      const res = createResponse();

      await expect(
        controller.confirmTotpReplacement(
          mockUser,
          { otp: '000000' },
          auditReq,
          res,
        ),
      ).rejects.toThrow('bad code');
      expect(audit.record).not.toHaveBeenCalled();
      expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it('loginWithCode: only unblocks an account protected by the second factor', async () => {
      vi.mocked(authService.loginWithCode).mockResolvedValue({
        kind: 'password-login-required',
      });
      const res = createResponse();

      const result = await controller.loginWithCode(
        { email: 'bob@example.com', otp: '123456' } as never,
        auditReq,
        res,
      );

      expect(result).toEqual({ passwordLoginRequired: true });
      expect(res.cookie).not.toHaveBeenCalled();
      expect(loginTracker.recordLogin).not.toHaveBeenCalled();
    });
  });

  describe('resendLoginCode', () => {
    it('delegates to the service and returns ok', async () => {
      vi.mocked(authService.resendLoginCode).mockResolvedValue(
        undefined as never,
      );

      const result = await controller.resendLoginCode(
        {
          email: 'bob@example.com',
        } as never,
        auditReq,
      );

      expect(authService.resendLoginCode).toHaveBeenCalledWith(
        'bob@example.com',
      );
      expect(result).toEqual({ ok: true });
    });
  });

  describe('me', () => {
    it('returns the full user profile', async () => {
      const profile = { ...mockUser, userInfos: null };
      vi.mocked(authService.getUserProfile).mockResolvedValue(profile as never);

      const result = await controller.me(mockUser);

      expect(authService.getUserProfile).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({ user: profile });
    });
  });

  describe('audit trail', () => {
    const device = 'b'.repeat(64);
    const reqWithDevice = {
      ip: '203.0.113.7',
      cookies: { __device: device },
    } as unknown as Request;

    beforeEach(() => {
      vi.mocked(authService.login).mockResolvedValue({
        user: mockUser,
        token: 't',
        refreshToken: 'r',
      } as never);
    });

    it('records SIGNUP with ip and no actor (anti-enumeration)', async () => {
      await controller.signup({ gender: Gender.MALE } as never, auditReq);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.SIGNUP,
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('records LOGIN_SUCCESS with actor, ip and a freshly issued device cookie', async () => {
      const res = createResponse();
      await controller.login(
        { email: 'a', password: 'b' } as never,
        auditReq,
        res,
      );

      const recorded = vi.mocked(loginTracker.recordLogin).mock.calls[0][0];
      expect(recorded).toMatchObject({
        action: AuditAction.LOGIN_SUCCESS,
        user: mockUser,
        ip: '203.0.113.7',
      });
      expect(recorded.deviceId).toMatch(/^[0-9a-f]{64}$/);
      expect(res.cookie).toHaveBeenCalledWith(
        '__device',
        recorded.deviceId,
        expect.objectContaining({ httpOnly: true, secure: true }),
      );
    });

    it('reuses the existing device cookie without issuing a new one', async () => {
      const res = createResponse();
      await controller.login(
        { email: 'a', password: 'b' } as never,
        reqWithDevice,
        res,
      );

      expect(loginTracker.recordLogin).toHaveBeenCalledWith(
        expect.objectContaining({ deviceId: device }),
      );
      expect(res.cookie).not.toHaveBeenCalledWith(
        '__device',
        expect.anything(),
        expect.anything(),
      );
    });

    it('records LOGIN_FAILED (no actor) and rethrows when login fails', async () => {
      const error = new UnauthorizedException('bad credentials');
      vi.mocked(authService.login).mockRejectedValue(error);
      const res = createResponse();

      await expect(
        controller.login(
          { email: 'a', password: 'b' } as never,
          reqWithDevice,
          res,
        ),
      ).rejects.toBe(error);

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.LOGIN_FAILED,
        ip: '203.0.113.7',
        deviceId: device,
      });
      expect(loginTracker.recordLogin).not.toHaveBeenCalled();
      expect(res.cookie).not.toHaveBeenCalled();
    });

    it('records LOGOUT with the actor', async () => {
      await controller.logout(mockUser, reqWithDevice, createResponse());
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.LOGOUT,
        actorUserId: 'user-1',
        ip: '203.0.113.7',
        deviceId: device,
      });
    });

    it('records PASSWORD_RESET_REQUESTED without any actor', async () => {
      await controller.forgotPassword({ email: 'x@y.z' } as never, auditReq);
      const entry = vi.mocked(audit.record).mock.calls[0][0];
      expect(entry.action).toBe(AuditAction.PASSWORD_RESET_REQUESTED);
      expect(entry).not.toHaveProperty('actorUserId');
    });

    it('records PASSWORD_RESET with the user whose password changed', async () => {
      vi.mocked(authService.resetPassword).mockResolvedValue({
        userId: 'user-7',
      } as never);
      await controller.resetPassword(
        { token: 't', newPassword: 'n' } as never,
        auditReq,
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.PASSWORD_RESET,
          actorUserId: 'user-7',
        }),
      );
    });

    it('records LOGIN_RECOVERY_SUCCESS with actor and device cookie', async () => {
      vi.mocked(authService.loginWithCode).mockResolvedValue({
        user: mockUser,
        token: 't',
        refreshToken: 'r',
      } as never);
      await controller.loginWithCode(
        { email: 'a', otp: '123456' } as never,
        reqWithDevice,
        createResponse(),
      );
      expect(loginTracker.recordLogin).toHaveBeenCalledWith({
        action: AuditAction.LOGIN_RECOVERY_SUCCESS,
        user: mockUser,
        ip: '203.0.113.7',
        deviceId: device,
      });
    });

    it('records LOGIN_RECOVERY_CODE_REQUESTED without any actor', async () => {
      await controller.resendLoginCode({ email: 'a' } as never, auditReq);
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
    'verifyAdminInvitationCode',
    'resendAdminInvitationCode',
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
