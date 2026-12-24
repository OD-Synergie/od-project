import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  getRefreshTokensByEmail,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';

test.describe('Logout', () => {
  const testUser = {
    email: 'test-logout@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Logout',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    const passwordHash = await hashPassword(testUser.password);
    await createTestUser({ ...testUser, password: passwordHash });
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
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  }

  test('clears session cookies and redirects to login', async ({
    page,
    context,
  }) => {
    await login(page);

    await page.getByTestId('logout-button').click();

    // Redirige vers la connexion, plus de session.
    await expect(page).toHaveURL(/\/login(\?|$)/, { timeout: 10000 });
    await expect(page.getByTestId('header-login-button')).toBeVisible();

    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === '__session')).toBeFalsy();
    expect(cookies.find((c) => c.name === '__refresh')).toBeFalsy();
  });

  test('protected API returns 401 after logout', async ({ page }) => {
    await login(page);

    await page.getByTestId('logout-button').click();
    await expect(page).toHaveURL(/\/login(\?|$)/, { timeout: 10000 });

    const res = await page.request.get('/api/auth/me');
    expect(res.status()).toBe(401);
  });

  test('revokes all refresh tokens in DB and refresh is rejected', async ({
    page,
  }) => {
    await login(page);

    // Après login : au moins un refresh token actif.
    const before = await getRefreshTokensByEmail(testUser.email);
    expect(before.length).toBeGreaterThanOrEqual(1);
    expect(before.some((t) => t.revokedAt === null)).toBe(true);

    await page.getByTestId('logout-button').click();
    await expect(page).toHaveURL(/\/login(\?|$)/, { timeout: 10000 });

    // Tous les refresh tokens du user sont révoqués.
    const after = await getRefreshTokensByEmail(testUser.email);
    expect(after.length).toBeGreaterThanOrEqual(1);
    expect(after.every((t) => t.revokedAt !== null)).toBe(true);

    // Et le refresh est refusé (cookie effacé + tokens révoqués).
    const csrf = await getCsrfToken(page);
    const res = await page.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(res.status()).toBe(401);
  });
});
