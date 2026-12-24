import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./axios', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

import { api } from './axios';
import {
  getMe,
  signin,
  signup,
  logoutApi,
  verifyEmailCode,
  resendVerification,
  forgotPassword,
  resetPassword,
  loginWithCode,
  resendLoginCode,
  verifyTwoFactor,
  resendTwoFactor,
  verifyAdminInvitationCode,
  resendAdminInvitationCode,
  changePassword,
  setTwoFactor,
  startTotp,
  confirmTotp,
  startTotpReplacement,
  confirmTotpReplacement,
} from './auth.api';

const mockApi = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  mockApi.get.mockReset();
  mockApi.post.mockReset();
  mockApi.patch.mockReset();
});

describe('auth.api', () => {
  it('getMe returns the unwrapped user from /auth/me', async () => {
    mockApi.get.mockResolvedValue({ data: { user: { id: 'u1' } } });

    await expect(getMe()).resolves.toEqual({ id: 'u1' });
    expect(mockApi.get).toHaveBeenCalledWith('/auth/me');
  });

  it('signin posts credentials to /auth/login', async () => {
    const payload = { email: 'a@b.c', password: 'pwd' };
    mockApi.post.mockResolvedValue({ data: {} });

    await signin(payload as never);

    expect(mockApi.post).toHaveBeenCalledWith('/auth/login', payload);
  });

  it('signin returns the body: a session or a second-factor challenge', async () => {
    mockApi.post.mockResolvedValue({
      data: { twoFactorRequired: true, challengeToken: 'tok' },
    });

    await expect(signin({ email: 'a@b.c', password: 'p' })).resolves.toEqual({
      twoFactorRequired: true,
      challengeToken: 'tok',
    });
  });

  it('signup posts the payload to /auth/signup', async () => {
    const payload = {
      email: 'a@b.c',
      password: 'pwd',
      firstName: 'A',
      lastName: 'B',
    };
    mockApi.post.mockResolvedValue({ data: {} });

    await signup(payload as never);

    expect(mockApi.post).toHaveBeenCalledWith('/auth/signup', payload);
  });

  it('logoutApi posts to /auth/logout', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await logoutApi();
    expect(mockApi.post).toHaveBeenCalledWith('/auth/logout');
  });

  it('verifyEmailCode posts the email and the code as text', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await verifyEmailCode('a@b.c', '042917');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/verify-email-code', {
      email: 'a@b.c',
      code: '042917',
    });
  });

  it('resendVerification wraps the email in the body', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await resendVerification('a@b.c');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/resend-verification', {
      email: 'a@b.c',
    });
  });

  it('forgotPassword wraps the email in the body', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await forgotPassword('a@b.c');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/forgot-password', {
      email: 'a@b.c',
    });
  });

  it('resetPassword wraps the token and new password in the body', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await resetPassword('tok-123', 'NewPassword456!');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/reset-password', {
      token: 'tok-123',
      newPassword: 'NewPassword456!',
    });
  });

  it('loginWithCode wraps the email and code in the body', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await loginWithCode('a@b.c', '123456');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/login-with-code', {
      email: 'a@b.c',
      otp: '123456',
    });
  });

  it('resendLoginCode wraps the email in the body', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await resendLoginCode('a@b.c');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/resend-login-code', {
      email: 'a@b.c',
    });
  });

  it('loginWithCode returns the body (session or password login required)', async () => {
    mockApi.post.mockResolvedValue({ data: { passwordLoginRequired: true } });
    await expect(loginWithCode('a@b.c', '123456')).resolves.toEqual({
      passwordLoginRequired: true,
    });
  });

  it('verifyAdminInvitationCode posts the email and the code, returns the reset token', async () => {
    mockApi.post.mockResolvedValue({ data: { resetToken: 'reset-token' } });

    await expect(
      verifyAdminInvitationCode('alice@example.com', '012345'),
    ).resolves.toBe('reset-token');
    expect(mockApi.post).toHaveBeenCalledWith(
      '/auth/admin-invitation/verify-code',
      { email: 'alice@example.com', code: '012345' },
    );
  });

  it('resendAdminInvitationCode wraps the email in the body', async () => {
    mockApi.post.mockResolvedValue({ data: { ok: true } });

    await resendAdminInvitationCode('alice@example.com');
    expect(mockApi.post).toHaveBeenCalledWith(
      '/auth/admin-invitation/resend-code',
      { email: 'alice@example.com' },
    );
  });

  it('verifyTwoFactor posts the challenge token and the code', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await verifyTwoFactor('tok', '012345');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/login/verify-2fa', {
      challengeToken: 'tok',
      otp: '012345',
    });
  });

  it('resendTwoFactor posts the challenge token', async () => {
    mockApi.post.mockResolvedValue({ data: {} });
    await resendTwoFactor('tok');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/login/resend-2fa', {
      challengeToken: 'tok',
    });
  });

  it('startTotp sends the password and returns the secret and the URI', async () => {
    mockApi.post.mockResolvedValue({
      data: { secret: 'SECRET', otpauthUri: 'otpauth://totp/x' },
    });
    await expect(startTotp('secret')).resolves.toEqual({
      secret: 'SECRET',
      otpauthUri: 'otpauth://totp/x',
    });
    expect(mockApi.post).toHaveBeenCalledWith('/auth/two-factor/totp/setup', {
      password: 'secret',
    });
  });

  it('confirmTotp sends the first code', async () => {
    mockApi.post.mockResolvedValue({ data: { twoFactorMethod: 'TOTP' } });
    await expect(confirmTotp('123456')).resolves.toBeUndefined();
    expect(mockApi.post).toHaveBeenCalledWith('/auth/two-factor/totp/confirm', {
      otp: '123456',
    });
  });

  it('startTotpReplacement sends the password and the current code', async () => {
    mockApi.post.mockResolvedValue({
      data: { secret: 'NEW', otpauthUri: 'otpauth://totp/new' },
    });
    await expect(startTotpReplacement('secret', '123456')).resolves.toEqual({
      secret: 'NEW',
      otpauthUri: 'otpauth://totp/new',
    });
    expect(mockApi.post).toHaveBeenCalledWith('/auth/two-factor/totp/replace', {
      password: 'secret',
      otp: '123456',
    });
  });

  it('confirmTotpReplacement sends the code of the new app', async () => {
    mockApi.post.mockResolvedValue({ data: { twoFactorMethod: 'TOTP' } });
    await confirmTotpReplacement('654321');
    expect(mockApi.post).toHaveBeenCalledWith(
      '/auth/two-factor/totp/replace/confirm',
      { otp: '654321' },
    );
  });

  it('changePassword posts both passwords', async () => {
    mockApi.post.mockResolvedValue({ data: { ok: true } });
    await changePassword('Old1!', 'New1!');
    expect(mockApi.post).toHaveBeenCalledWith('/auth/change-password', {
      currentPassword: 'Old1!',
      newPassword: 'New1!',
    });
  });

  it('setTwoFactor sends no password to enable, the password to disable', async () => {
    mockApi.patch.mockResolvedValue({ data: { twoFactorEnabled: true } });
    await expect(setTwoFactor(true)).resolves.toEqual({
      twoFactorEnabled: true,
    });
    expect(mockApi.patch.mock.calls.at(-1)?.[1]).toStrictEqual({
      enabled: true,
    });

    mockApi.patch.mockResolvedValue({ data: { twoFactorEnabled: false } });
    await setTwoFactor(false, 'secret');
    expect(mockApi.patch).toHaveBeenLastCalledWith('/auth/two-factor', {
      enabled: false,
      password: 'secret',
    });
  });
});
