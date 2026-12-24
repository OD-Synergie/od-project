import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  createTestAdmin,
  getUserByEmail,
  getUserInfosByEmail,
  blockUser,
} from '../../helpers/db';
import { loginAdminUi } from '../../helpers/auth';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';

/**
 * Blocage automatique après LOGIN_RECOVERY_THRESHOLD échecs (3 en dev/test,
 * cf. apps/web-back/.env). Le compte
 * `isBlocked` ne se débloque qu'en saisissant le code reçu par mail
 * (POST /auth/login-with-code, cf. login-recovery.spec.ts) ou via l'admin
 * (filet de secours manuel, conservé ici).
 */
test.describe('Login - account blocking', () => {
  const testUser = {
    email: 'test-blocked@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Blocked',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  const testAdmin = {
    email: 'admin-unblock@example.com',
    password: 'AdminPassword123!',
    firstName: 'Admin',
    lastName: 'Unblock',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    await createTestUser({
      ...testUser,
      password: await hashPassword(testUser.password),
    });
    await createTestAdmin({
      ...testAdmin,
      password: await hashPassword(testAdmin.password),
    });
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  async function loginUi(page: Page, email: string, password: string) {
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(email);
    await page.getByTestId('login-password-input').fill(password);
    await page.getByTestId('login-submit-button').click();
  }

  test('blocks the account after 3 failed login attempts', async ({ page }) => {
    const csrf = await getCsrfToken(page);

    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await page.request.post('/api/auth/login', {
        headers: { 'x-csrf-token': csrf },
        data: { email: testUser.email, password: 'WrongPassword123!' },
      });
      statuses.push(res.status());
    }

    // 2 premiers échecs = identifiants invalides (401), le 3e bascule en
    // recovery (403, errorCode LOGIN_RECOVERY_REQUIRED).
    expect(statuses.slice(0, 2)).toEqual([401, 401]);
    expect(statuses[2]).toBe(403);

    const lastResponse = await page.request.post('/api/auth/login', {
      headers: { 'x-csrf-token': csrf },
      data: { email: testUser.email, password: testUser.password },
    });
    expect(lastResponse.status()).toBe(403);
    const body = await lastResponse.json();
    expect(body.errorCode).toBe('LOGIN_RECOVERY_REQUIRED');

    const infos = await getUserInfosByEmail(testUser.email);
    expect(infos?.isBlocked).toBe(true);
  });

  test('blocked account is rejected even with the correct password, recovery code form appears', async ({
    page,
  }) => {
    await blockUser(testUser.email);

    await loginUi(page, testUser.email, testUser.password);

    await expect(page.getByTestId('login-recovery-code-form')).toBeVisible({
      timeout: 5000,
    });
    await expect(
      page.getByTestId('login-recovery-required-alert'),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('admin unblock restores the ability to log in with password', async ({
    page,
    context,
  }) => {
    await blockUser(testUser.email);
    const blocked = await getUserByEmail(testUser.email);
    expect(blocked).toBeTruthy();

    // 1. L'admin se connecte et débloque le user.
    await loginAdminUi(page, testAdmin.email, testAdmin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });

    const csrf = await getCsrfToken(page);
    const unblock = await page.request.patch(
      `/api/admin/users/${blocked!.id}/unblock`,
      { headers: { 'x-csrf-token': csrf } },
    );
    expect(unblock.status()).toBe(200);

    const afterUnblock = await getUserInfosByEmail(testUser.email);
    expect(afterUnblock?.isBlocked).toBe(false);

    // 2. On repart d'une session propre puis le user se reconnecte avec succès,
    //    mot de passe classique (plus besoin de code, le blocage est levé).
    await context.clearCookies();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
    await loginUi(page, testUser.email, testUser.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });
});
