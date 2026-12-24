import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  getUserInfosByEmail,
} from '../helpers/db';
import { hashPassword } from '../helpers/encryption';
import { getCsrfToken } from '../helpers/csrf';

test.describe('RGPD consent', () => {
  const user = {
    email: 'rgpd-user@example.com',
    password: 'UserPassword123!',
    firstName: 'Rgpd',
    lastName: 'User',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    // createTestUser pose rgpdConsent par défaut à false → modale éligible.
    await createTestUser({
      ...user,
      password: await hashPassword(user.password),
    });
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(user.email);
    await page.getByTestId('login-password-input').fill(user.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  }

  test('PATCH /api/users/me/rgpd-consent records consent (API)', async ({
    page,
  }) => {
    await login(page);

    expect((await getUserInfosByEmail(user.email))?.rgpdConsent).toBe(false);

    const csrf = await getCsrfToken(page);
    const res = await page.request.patch('/api/users/me/rgpd-consent', {
      headers: { 'x-csrf-token': csrf },
      data: { rgpdConsent: true },
    });
    expect(res.status()).toBe(204);

    expect((await getUserInfosByEmail(user.email))?.rgpdConsent).toBe(true);
  });

  test('RGPD modal appears and accepting it records consent (UI)', async ({
    page,
  }) => {
    await login(page);

    // Reveal différé (~500ms) pour un USER non consentant.
    await expect(page.getByTestId('rgpd-modal')).toBeVisible({ timeout: 5000 });

    await page.getByTestId('rgpd-accept-button').click();
    await expect(page.getByTestId('rgpd-modal')).toBeHidden();

    // Le consentement est persisté (PATCH déclenché par le clic).
    await expect
      .poll(async () => (await getUserInfosByEmail(user.email))?.rgpdConsent, {
        timeout: 5000,
      })
      .toBe(true);
  });
});
