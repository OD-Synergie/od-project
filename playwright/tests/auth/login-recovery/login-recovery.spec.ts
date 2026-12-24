import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  getUserInfosByEmail,
  getLatestLoginRecoveryCodeFromOutbox,
  exhaustLoginRecoveryCodes,
  getPasswordResetLinks,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';

/**
 * Récupération de connexion par code email, self-service, après
 * LOGIN_RECOVERY_THRESHOLD (3) échecs de mot de passe, sans intervention
 * d'un admin — cf. login-blocked.spec.ts pour le blocage lui-même et le filet
 * de secours admin.
 */
test.describe('Login recovery by code', () => {
  async function loginUi(page: Page, email: string, password: string) {
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(email);
    await page.getByTestId('login-password-input').fill(password);
    await page.getByTestId('login-submit-button').click();
  }

  /** Déclenche le seuil (3 échecs) via l'API, sans passer par l'UI (rapide). */
  async function triggerRecovery(page: Page, email: string) {
    const csrf = await getCsrfToken(page);
    for (let i = 0; i < 3; i++) {
      await page.request.post('/api/auth/login', {
        headers: { 'x-csrf-token': csrf },
        data: { email, password: 'WrongPassword123!' },
      });
    }
  }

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

  test('3 failed attempts issue a code, entering it logs in and unblocks the account', async ({
    page,
  }) => {
    const testUser = {
      email: 'recovery-success@example.com',
      password: 'Password123!',
      firstName: 'Recovery',
      lastName: 'Success',
    };
    await createTestUser({
      ...testUser,
      password: await hashPassword(testUser.password),
    });

    await triggerRecovery(page, testUser.email);

    const otp = await getLatestLoginRecoveryCodeFromOutbox(testUser.email);
    expect(otp).toMatch(/^\d{6}$/);

    // Retenter la connexion (mot de passe correct) bascule sur le formulaire code.
    await loginUi(page, testUser.email, testUser.password);
    await expect(page.getByTestId('login-recovery-code-form')).toBeVisible({
      timeout: 5000,
    });

    await page.getByTestId('login-recovery-code-input').fill(otp!);
    await page.getByTestId('login-recovery-code-submit-button').click();

    await expect(page).toHaveURL('/home', { timeout: 10000 });
    await expect(page.getByTestId('logout-button')).toBeVisible();

    const infos = await getUserInfosByEmail(testUser.email);
    expect(infos?.isBlocked).toBe(false);
  });

  test('resend code: the new code works, the previous one is invalidated', async ({
    page,
  }) => {
    const testUser = {
      email: 'recovery-resend@example.com',
      password: 'Password123!',
      firstName: 'Recovery',
      lastName: 'Resend',
    };
    await createTestUser({
      ...testUser,
      password: await hashPassword(testUser.password),
    });

    await triggerRecovery(page, testUser.email);
    const firstOtp = await getLatestLoginRecoveryCodeFromOutbox(testUser.email);
    expect(firstOtp).toMatch(/^\d{6}$/);

    await loginUi(page, testUser.email, testUser.password);
    await expect(page.getByTestId('login-recovery-code-form')).toBeVisible({
      timeout: 5000,
    });

    await page.getByTestId('resend-login-code-button').click();
    await expect(
      page.getByTestId('resend-login-code-confirmation'),
    ).toBeVisible({
      timeout: 5000,
    });

    await page.waitForTimeout(500); // laisse au back le temps de traiter
    const secondOtp = await getLatestLoginRecoveryCodeFromOutbox(
      testUser.email,
    );
    expect(secondOtp).toBeTruthy();
    expect(secondOtp).not.toBe(firstOtp);

    // L'ancien code est désormais invalide.
    await page.getByTestId('login-recovery-code-input').fill(firstOtp!);
    await page.getByTestId('login-recovery-code-submit-button').click();
    await expect(
      page.getByTestId('login-recovery-code-error-alert'),
    ).toBeVisible({
      timeout: 5000,
    });

    // Le nouveau code, lui, fonctionne.
    await page.getByTestId('login-recovery-code-input').fill(secondOtp!);
    await page.getByTestId('login-recovery-code-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('once the daily quota of codes is reached, a reset link is sent instead; it is never replaced and unblocks the account', async ({
    page,
  }) => {
    const testUser = {
      email: 'recovery-quota@example.com',
      password: 'Password123!',
      firstName: 'Recovery',
      lastName: 'Quota',
    };
    const newPassword = 'Nouveau-Pass123!';
    await createTestUser({
      ...testUser,
      password: await hashPassword(testUser.password),
    });
    await exhaustLoginRecoveryCodes(testUser.email);

    await triggerRecovery(page, testUser.email);

    // Ni code, ni réponse différente : un lien part à la place.
    expect(
      await getLatestLoginRecoveryCodeFromOutbox(testUser.email),
    ).toBeNull();
    const links = await getPasswordResetLinks(testUser.email);
    expect(links).toHaveLength(1);
    expect(links[0].reason).toBe('code-quota');

    // Un renvoi ne remplace pas le lien en circulation (il ne l'annule pas).
    const resend = await page.request.post('/api/auth/resend-login-code', {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { email: testUser.email },
    });
    expect(resend.ok()).toBe(true);
    expect(await getPasswordResetLinks(testUser.email)).toHaveLength(1);

    // Le lien fonctionne et débloque le compte.
    await page.goto(`/reset-password#token=${links[0].token}`);
    await page.getByTestId('reset-password-new-input').fill(newPassword);
    await page.getByTestId('reset-password-confirm-input').fill(newPassword);
    await page.getByTestId('reset-password-submit-button').click();
    await expect(page.getByTestId('reset-password-success')).toBeVisible({
      timeout: 10000,
    });
    expect((await getUserInfosByEmail(testUser.email))?.isBlocked).toBe(false);

    await loginUi(page, testUser.email, newPassword);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('wrong code shows an error and does not log in', async ({ page }) => {
    const testUser = {
      email: 'recovery-wrong-code@example.com',
      password: 'Password123!',
      firstName: 'Recovery',
      lastName: 'WrongCode',
    };
    await createTestUser({
      ...testUser,
      password: await hashPassword(testUser.password),
    });

    await triggerRecovery(page, testUser.email);

    await loginUi(page, testUser.email, testUser.password);
    await expect(page.getByTestId('login-recovery-code-form')).toBeVisible({
      timeout: 5000,
    });

    await page.getByTestId('login-recovery-code-input').fill('000000');
    await page.getByTestId('login-recovery-code-submit-button').click();

    await expect(
      page.getByTestId('login-recovery-code-error-alert'),
    ).toBeVisible({
      timeout: 5000,
    });
    await expect(page).toHaveURL(/\/login(\?|$)/);

    const infos = await getUserInfosByEmail(testUser.email);
    expect(infos?.isBlocked).toBe(true);
  });
});
