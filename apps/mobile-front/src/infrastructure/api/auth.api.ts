import { api } from './axios';
import type { LoginFormData, SignupFormData } from '../../schemas/auth.schema';
import type {
    LoginResponse,
    LoginWithCodeResponse,
    VerifyTwoFactorResponse,
} from '../../types/auth';

export async function getMe() {
    const { data } = await api.get('/auth/me');
    return data.user;
}

/**
 * Connexion. `trustToken` (jeton d'appareil de confiance gardé dans le
 * trousseau) dispense du second facteur pendant sa validité.
 */
export async function signin(
    payload: LoginFormData,
    trustToken?: string | null,
): Promise<LoginResponse> {
    const { data } = await api.post<LoginResponse>(
        '/auth/login',
        trustToken ? { ...payload, trustToken } : payload,
    );
    return data;
}

export async function signup(payload: SignupFormData) {
    return api.post('/auth/signup', payload);
}

export async function logoutApi() {
    return api.post('/auth/logout');
}

/** Vérification d'email par code à 6 chiffres (app mobile sans site web public). */
export async function verifyEmailCode(email: string, code: string) {
    return api.post('/auth/verify-email-code', { email, code });
}

/** Redemande un code de vérification (les anciens sont invalidés côté back). */
export async function resendVerification(email: string) {
    return api.post('/auth/resend-verification', { email });
}

/**
 * Demande un code de réinitialisation à 6 chiffres. La réponse ne dit pas si le
 * compte existe.
 */
export async function forgotPassword(email: string) {
    return api.post('/auth/forgot-password', { email });
}

export async function resetPassword(
    email: string,
    code: string,
    newPassword: string,
) {
    return api.post('/auth/reset-password', { email, code, newPassword });
}

/**
 * Change le mot de passe du compte connecté (`INVALID_PASSWORD` si l'actuel est
 * faux). Toutes les sessions sont fermées : rend les jetons de la nouvelle.
 */
export async function changePassword(
    currentPassword: string,
    newPassword: string,
): Promise<{ accessToken: string; refreshToken: string }> {
    const { data } = await api.post('/auth/change-password', {
        currentPassword,
        newPassword,
    });
    return data;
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

/** Saisie du code du second facteur : rend la session et le jeton de confiance. */
export async function verifyTwoFactor(
    challengeToken: string,
    otp: string,
): Promise<VerifyTwoFactorResponse> {
    const { data } = await api.post<VerifyTwoFactorResponse>(
        '/auth/login/verify-2fa',
        { challengeToken, otp },
    );
    return data;
}

/** Renvoi du code du second facteur (réponse identique qu'un code parte ou non). */
export async function resendTwoFactor(challengeToken: string) {
    return api.post('/auth/login/resend-2fa', { challengeToken });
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
