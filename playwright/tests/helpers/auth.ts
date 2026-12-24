import { APIResponse, Page, expect } from '@playwright/test';
import { getCsrfToken } from './csrf';
import {
  getLatestTwoFactorCodeFromOutbox,
  getTwoFactorMethod,
  nextTotpCode,
} from './db';

/**
 * Code du second facteur de ce compte : celui de l'application
 * d'authentification (TOTP), sinon le dernier envoyé par mail (lu dans
 * l'outbox, le mailer est `in-memory` en E2E).
 */
export async function secondFactorCode(email: string): Promise<string> {
  if ((await getTwoFactorMethod(email)) === 'TOTP') return nextTotpCode(email);
  const code = await getLatestTwoFactorCodeFromOutbox(email);
  if (!code) throw new Error(`Aucun code de second facteur pour ${email}`);
  return code;
}

/**
 * Saisit le code du second facteur sur l'écran affiché après le mot de passe
 * (code par mail ou code TOTP, cf. `secondFactorCode`).
 */
export async function enterTwoFactorCode(
  page: Page,
  email: string,
): Promise<void> {
  await expect(page.getByTestId('two-factor-form')).toBeVisible({
    timeout: 10000,
  });
  const code = await secondFactorCode(email);
  await page.getByTestId('two-factor-code-input').fill(code);
  await page.getByTestId('two-factor-submit-button').click();
}

/**
 * Connexion d'un administrateur par l'interface : mot de passe, puis code du
 * second facteur (obligatoire pour un ADMIN), puis arrivée sur /admin.
 */
export async function loginAdminUi(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-email-input').fill(email);
  await page.getByTestId('login-password-input').fill(password);
  await page.getByTestId('login-submit-button').click();
  await enterTwoFactorCode(page, email);
  await expect(page).toHaveURL('/admin', { timeout: 10000 });
}

/**
 * Connexion par l'API, en passant le second facteur s'il est demandé.
 * Renvoie la réponse finale : celle du login, ou celle de la saisie du code.
 * Prérequis : CSRF initialisé (`initializeCsrf`).
 */
export async function loginViaApiWithTwoFactor(
  page: Page,
  email: string,
  password: string,
): Promise<APIResponse> {
  const res = await page.request.post('/api/auth/login', {
    headers: { 'x-csrf-token': await getCsrfToken(page) },
    data: { email, password },
  });
  if (!res.ok()) return res;
  const body = (await res.json()) as {
    twoFactorRequired?: boolean;
    challengeToken?: string;
  };
  if (!body.twoFactorRequired) return res;
  const otp = await secondFactorCode(email);
  return page.request.post('/api/auth/login/verify-2fa', {
    headers: { 'x-csrf-token': await getCsrfToken(page) },
    data: { challengeToken: body.challengeToken, otp },
  });
}
