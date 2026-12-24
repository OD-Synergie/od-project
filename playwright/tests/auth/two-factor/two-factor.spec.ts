import { test, expect, Page, Browser } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  createTestAdmin,
  getLatestTwoFactorCodeFromOutbox,
  getLatestLoginRecoveryCodeFromOutbox,
  getSecurityNotices,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';
import { enterTwoFactorCode, loginAdminUi } from '../../helpers/auth';

/**
 * Second facteur de connexion (code par mail après le mot de passe) :
 * activation par l'utilisateur, saisie, erreurs, renvoi, appareil de
 * confiance, désactivation, administrateurs, récupération de connexion.
 */
test.describe('Second facteur de connexion', () => {
  const user = {
    email: 'two-factor-user@example.com',
    password: 'UserPassword123!',
    firstName: 'Deux',
    lastName: 'Facteurs',
  };

  async function submitPassword(page: Page, email: string, password: string) {
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(email);
    await page.getByTestId('login-password-input').fill(password);
    await page.getByTestId('login-submit-button').click();
  }

  async function typeCode(page: Page, code: string) {
    await page.getByTestId('two-factor-code-input').fill(code);
    await page.getByTestId('two-factor-submit-button').click();
  }

  /** Un autre code à 6 chiffres que celui attendu. */
  const wrong = (code: string) =>
    String((Number(code) + 1) % 1_000_000).padStart(6, '0');

  /** Nouveau navigateur : aucun cookie, donc aucun appareil de confiance. */
  async function freshPage(browser: Browser): Promise<Page> {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    return context.newPage();
  }

  async function createUser(twoFactorEnabled: boolean) {
    await createTestUser({
      ...user,
      password: await hashPassword(user.password),
      twoFactorEnabled,
    });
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

  test('a user without it logs in with the password only', async ({ page }) => {
    await createUser(false);

    await submitPassword(page, user.email, user.password);

    await expect(page).toHaveURL('/home', { timeout: 10000 });
    expect(await getLatestTwoFactorCodeFromOutbox(user.email)).toBeNull();
  });

  test('enabling it in "Mes infos" requires a code on the next new device', async ({
    page,
    browser,
  }) => {
    await createUser(false);
    await submitPassword(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.goto('/user-infos');
    await page.getByTestId('two-factor-enabled-radio').click();
    await expect(page.getByTestId('two-factor-enabled-radio')).toBeChecked();

    const other = await freshPage(browser);
    await submitPassword(other, user.email, user.password);
    await expect(other.getByTestId('two-factor-form')).toBeVisible({
      timeout: 10000,
    });
    await enterTwoFactorCode(other, user.email);
    await expect(other).toHaveURL('/home', { timeout: 10000 });
    await other.context().close();
  });

  test('the session only opens once the right code is entered', async ({
    page,
  }) => {
    await createUser(true);
    await submitPassword(page, user.email, user.password);
    await expect(page.getByTestId('two-factor-form')).toBeVisible({
      timeout: 10000,
    });

    // Pas de session avant le code : /me est refusé.
    const me = await page.request.get('/api/auth/me');
    expect(me.status()).toBe(401);

    const code = await getLatestTwoFactorCodeFromOutbox(user.email);
    await typeCode(page, wrong(code!));
    await expect(page.getByTestId('two-factor-error')).toBeVisible();

    await typeCode(page, code!);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('after 3 wrong codes, even the right one is refused', async ({
    page,
  }) => {
    await createUser(true);
    await submitPassword(page, user.email, user.password);
    await expect(page.getByTestId('two-factor-form')).toBeVisible({
      timeout: 10000,
    });
    const code = await getLatestTwoFactorCodeFromOutbox(user.email);

    for (let i = 0; i < 3; i++) {
      await typeCode(page, wrong(code!));
      await expect(page.getByTestId('two-factor-error')).toBeVisible();
    }
    await typeCode(page, code!);

    await expect(page.getByTestId('two-factor-error')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('a resent code replaces the previous one', async ({ page }) => {
    await createUser(true);
    await submitPassword(page, user.email, user.password);
    await expect(page.getByTestId('two-factor-form')).toBeVisible({
      timeout: 10000,
    });
    const first = await getLatestTwoFactorCodeFromOutbox(user.email);

    await page.getByTestId('two-factor-resend-button').click();
    await expect(
      page.getByTestId('two-factor-resend-confirmation'),
    ).toBeVisible();
    const second = await getLatestTwoFactorCodeFromOutbox(user.email);
    expect(second).toMatch(/^\d{6}$/);
    expect(second).not.toBe(first);

    await typeCode(page, first!);
    await expect(page.getByTestId('two-factor-error')).toBeVisible();
    await typeCode(page, second!);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('a trusted device logs in again without a code', async ({ page }) => {
    await createUser(true);
    await submitPassword(page, user.email, user.password);
    await enterTwoFactorCode(page, user.email);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.getByTestId('logout-button').click();
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });

    await submitPassword(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('disabling requires the password, then no code is asked anymore', async ({
    page,
    browser,
  }) => {
    await createUser(true);
    await submitPassword(page, user.email, user.password);
    await enterTwoFactorCode(page, user.email);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.goto('/user-infos');
    await page.getByTestId('two-factor-disabled-radio').click();
    // Le bouton reflète l'état enregistré : il reste « Activée » tant que la
    // désactivation n'est pas confirmée par le mot de passe.
    await expect(page.getByTestId('two-factor-disable-dialog')).toBeVisible();
    await page
      .getByTestId('two-factor-password-input')
      .fill('WrongPassword123!');
    await page.getByTestId('two-factor-confirm-disable-button').click();
    await expect(page.getByTestId('two-factor-dialog-error')).toBeVisible();
    await expect(page.getByTestId('two-factor-enabled-radio')).toBeChecked();

    await page.getByTestId('two-factor-password-input').fill(user.password);
    await page.getByTestId('two-factor-confirm-disable-button').click();
    await expect(page.getByTestId('two-factor-disabled-radio')).toBeChecked();
    // Le titulaire est prévenu par mail (une session volée ne doit pas retirer la protection en silence).
    expect(await getSecurityNotices(user.email)).toEqual([
      'TWO_FACTOR_DISABLED',
    ]);

    const other = await freshPage(browser);
    await submitPassword(other, user.email, user.password);
    await expect(other).toHaveURL('/home', { timeout: 10000 });
    await other.context().close();
  });

  test('an administrator always gets a code and cannot disable it', async ({
    page,
  }) => {
    const admin = {
      email: 'two-factor-admin@example.com',
      password: 'AdminPassword123!',
      firstName: 'Admin',
      lastName: 'Deux',
    };
    await createTestAdmin({
      ...admin,
      password: await hashPassword(admin.password),
    });

    await loginAdminUi(page, admin.email, admin.password);

    await page.goto('/user-infos');
    await expect(page.getByTestId('two-factor-mandatory-note')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId('two-factor-enabled-radio')).toBeChecked();
    await expect(page.getByTestId('two-factor-disabled-radio')).toBeDisabled();

    // L'API refuse aussi, même avec le bon mot de passe.
    const res = await page.request.patch('/api/auth/two-factor', {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { enabled: false, password: admin.password },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).errorCode).toBe('TWO_FACTOR_MANDATORY');
  });

  test('a recovery code only unblocks a protected account: password then code follow', async ({
    page,
  }) => {
    await createUser(true);
    const csrf = await getCsrfToken(page);
    for (let i = 0; i < 3; i++) {
      await page.request.post('/api/auth/login', {
        headers: { 'x-csrf-token': csrf },
        data: { email: user.email, password: 'WrongPassword123!' },
      });
    }
    const recoveryCode = await getLatestLoginRecoveryCodeFromOutbox(user.email);

    await submitPassword(page, user.email, user.password);
    await expect(page.getByTestId('login-recovery-code-form')).toBeVisible({
      timeout: 10000,
    });
    await page.getByTestId('login-recovery-code-input').fill(recoveryCode!);
    await page.getByTestId('login-recovery-code-submit-button').click();

    await expect(page.getByTestId('login-info-alert')).toBeVisible({
      timeout: 10000,
    });
    await expect(page).toHaveURL(/\/login/);

    await page.getByTestId('login-password-input').fill(user.password);
    await page.getByTestId('login-submit-button').click();
    await enterTwoFactorCode(page, user.email);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });
});
