import { api } from './axios';
import { LoginFormData, SignupFormData } from '@schemas/auth.schema';
import type {
  LoginResponse,
  LoginWithCodeResponse,
  TotpEnrollment,
} from '@typings/auth';

export async function getMe() {
  const { data } = await api.get('/auth/me');
  return data.user;
}

export async function signin(payload: LoginFormData): Promise<LoginResponse> {
  const { data } = await api.post<LoginResponse>('/auth/login', payload);
  return data;
}

export async function signup(payload: SignupFormData) {
  return api.post('/auth/signup', payload);
}

export async function logoutApi() {
  return api.post('/auth/logout');
}

export async function verifyEmailCode(email: string, code: string) {
  return api.post('/auth/verify-email-code', { email, code });
}

export async function resendVerification(email: string) {
  return api.post('/auth/resend-verification', { email });
}

export async function forgotPassword(email: string) {
  return api.post('/auth/forgot-password', { email });
}

export async function resetPassword(token: string, newPassword: string) {
  return api.post('/auth/reset-password', { token, newPassword });
}

/**
 * Change le mot de passe du compte connecté (`INVALID_PASSWORD` si l'actuel est
 * faux). Les autres sessions sont fermées, celle-ci reçoit de nouveaux cookies.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await api.post('/auth/change-password', { currentPassword, newPassword });
}

export async function loginWithCode(
  email: string,
  otp: string,
): Promise<LoginWithCodeResponse> {
  const { data } = await api.post<LoginWithCodeResponse>(
    '/auth/login-with-code',
    { email, otp },
  );
  return data;
}

export async function resendLoginCode(email: string) {
  return api.post('/auth/resend-login-code', { email });
}

export async function verifyAdminInvitationCode(
  email: string,
  code: string,
): Promise<string> {
  const { data } = await api.post<{ resetToken: string }>(
    '/auth/admin-invitation/verify-code',
    { email, code },
  );
  return data.resetToken;
}

export async function resendAdminInvitationCode(email: string) {
  return api.post('/auth/admin-invitation/resend-code', { email });
}

/** Saisie du code du second facteur : ouvre la session (cookies). */
export async function verifyTwoFactor(challengeToken: string, otp: string) {
  return api.post('/auth/login/verify-2fa', { challengeToken, otp });
}

/** Renvoi du code du second facteur (réponse identique qu'un code parte ou non). */
export async function resendTwoFactor(challengeToken: string) {
  return api.post('/auth/login/resend-2fa', { challengeToken });
}

/**
 * Début de l'activation d'une application d'authentification (administrateur) :
 * mot de passe (`INVALID_PASSWORD` sinon), puis secret et URI du QR code.
 */
export async function startTotp(password: string): Promise<TotpEnrollment> {
  const { data } = await api.post<TotpEnrollment>(
    '/auth/two-factor/totp/setup',
    { password },
  );
  return data;
}

/** Premier code de l'application : le compte passe en TOTP. */
export async function confirmTotp(otp: string): Promise<void> {
  await api.post('/auth/two-factor/totp/confirm', { otp });
}

/**
 * Remplacement de l'application (changement de téléphone), étape 1 : mot de
 * passe et code de l'application ACTUELLE ; rend le nouveau secret.
 */
export async function startTotpReplacement(
  password: string,
  otp: string,
): Promise<TotpEnrollment> {
  const { data } = await api.post<TotpEnrollment>(
    '/auth/two-factor/totp/replace',
    { password, otp },
  );
  return data;
}

/** Remplacement, étape 2 : code de la NOUVELLE application. */
export async function confirmTotpReplacement(otp: string): Promise<void> {
  await api.post('/auth/two-factor/totp/replace/confirm', { otp });
}

/**
 * Active ou désactive le second facteur du compte connecté. Désactiver demande
 * le mot de passe (`INVALID_PASSWORD` sinon).
 */
export async function setTwoFactor(
  enabled: boolean,
  password?: string,
): Promise<{ twoFactorEnabled: boolean }> {
  const { data } = await api.patch<{ twoFactorEnabled: boolean }>(
    '/auth/two-factor',
    password === undefined ? { enabled } : { enabled, password },
  );
  return data;
}
