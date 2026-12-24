import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  getLatestPasswordResetTokenFromOutbox,
  getRefreshTokensByEmail,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';

test.describe('Reset password', () => {
  const testUser = {
    email: 'test-reset-password@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Reset',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };
  const newPassword = 'NewPassword456!';

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  test('full flow: forgot-password → reset-password → old password rejected, new one works, sessions revoked', async ({
    page,
  }) => {
    await createTestUser({
      ...testUser,
      password: await hashPassword(testUser.password),
    });

    // 1. Établit une session existante (refresh token en DB) pour vérifier
    //    plus loin que le reset la révoque.
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    const beforeReset = await getRefreshTokensByEmail(testUser.email);
    expect(beforeReset.some((t) => t.revokedAt === null)).toBe(true);

    // 2. Demande de reset.
    await page.goto('/forgot-password');
    await page.getByTestId('forgot-password-email-input').fill(testUser.email);
    await page.getByTestId('forgot-password-submit-button').click();
    await expect(page.getByTestId('forgot-password-confirmation')).toBeVisible({
      timeout: 5000,
    });

    const token = await getLatestPasswordResetTokenFromOutbox(testUser.email);
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    // 3. Visite le lien reçu par mail (jeton dans le fragment) et réinitialise
    //    le mot de passe.
    await page.goto(`/reset-password#token=${encodeURIComponent(token!)}`);
    await page.getByTestId('reset-password-new-input').fill(newPassword);
    await page.getByTestId('reset-password-confirm-input').fill(newPassword);
    await page.getByTestId('reset-password-submit-button').click();
    await expect(page.getByTestId('reset-password-success')).toBeVisible({
      timeout: 5000,
    });

    // 4. Toutes les sessions existantes sont révoquées par le reset.
    const afterReset = await getRefreshTokensByEmail(testUser.email);
    expect(afterReset.every((t) => t.revokedAt !== null)).toBe(true);

    // 5. L'ancien mot de passe est rejeté.
    const csrf = await getCsrfToken(page);
    const oldPasswordAttempt = await page.request.post('/api/auth/login', {
      headers: { 'x-csrf-token': csrf },
      data: { email: testUser.email, password: testUser.password },
    });
    expect(oldPasswordAttempt.status()).toBe(401);

    // 6. Le nouveau mot de passe fonctionne.
    await page.getByTestId('reset-password-login-link').click();
    await expect(page).toHaveURL(/\/login(\?|$)/);
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(newPassword);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('shows error UI when token is invalid', async ({ page }) => {
    const fakeToken = 'a'.repeat(64);
    await page.goto(`/reset-password#token=${fakeToken}`);
    await page.getByTestId('reset-password-new-input').fill(newPassword);
    await page.getByTestId('reset-password-confirm-input').fill(newPassword);
    await page.getByTestId('reset-password-submit-button').click();

    await expect(page.getByTestId('reset-password-error-alert')).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows a link to request a new one when token is missing from URL', async ({
    page,
  }) => {
    await page.goto('/reset-password');
    await expect(page.getByTestId('reset-password-missing')).toBeVisible();
    await expect(page.getByTestId('request-new-link')).toBeVisible();
  });

  test('forgot-password: anti-enumeration — same confirmation for an unknown email', async ({
    page,
  }) => {
    await page.goto('/forgot-password');
    await page
      .getByTestId('forgot-password-email-input')
      .fill('unknown-user@example.com');
    await page.getByTestId('forgot-password-submit-button').click();
    await expect(page.getByTestId('forgot-password-confirmation')).toBeVisible({
      timeout: 5000,
    });
  });
});
