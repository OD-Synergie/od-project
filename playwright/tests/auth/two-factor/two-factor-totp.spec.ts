import { test, expect, Page, Browser } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  createTestAdmin,
  countTwoFactorCodesSent,
  getAuditLogs,
  getLatestLoginRecoveryCodeFromOutbox,
  getSecurityNotices,
  getTotpState,
  getTwoFactorMethod,
  nextTotpCode,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';
import {
  enterTwoFactorCode,
  loginAdminUi,
  secondFactorCode,
} from '../../helpers/auth';
import { currentStep, freshTotpCode, totpAt } from '../../helpers/totp';

/**
 * Application d'authentification (TOTP), obligatoire pour les
 * administrateurs : activation forcée sur /totp-setup (première connexion,
 * après une réinitialisation), connexion, anti-rejeu, blocage après 5 échecs,
 * remplacement par l'admin lui-même, réinitialisation par un super admin
 * seulement, durée de l'appareil de confiance, refus pour un utilisateur.
 * Aucun code de secours, aucun retour au mail.
 */
test.describe("Application d'authentification (TOTP)", () => {
  const admin = {
    email: 'totp-admin@example.com',
    password: 'AdminPassword123!',
    firstName: 'Tina',
    lastName: 'Totp',
  };

  async function createAdmin(
    data = admin,
    options: { totp?: boolean; superAdmin?: boolean } = {},
  ) {
    return createTestAdmin({
      ...data,
      ...options,
      password: await hashPassword(data.password),
    });
  }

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

  /** Nouveau navigateur : aucun cookie, donc aucun appareil de confiance. */
  async function freshPage(browser: Browser): Promise<Page> {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
    return page;
  }

  /**
   * Mot de passe correct par l'API : renvoie le jeton de défi. Le cookie
   * d'appareil de confiance est d'abord oublié, sinon il dispenserait du code.
   */
  async function challenge(page: Page): Promise<string> {
    await page.context().clearCookies({ name: '__2fa-trust' });
    const res = await page.request.post('/api/auth/login', {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { email: admin.email, password: admin.password },
    });
    const body = await res.json();
    expect(body).toMatchObject({ twoFactorRequired: true, method: 'TOTP' });
    return body.challengeToken;
  }

  async function verify(page: Page, challengeToken: string, otp: string) {
    return page.request.post('/api/auth/login/verify-2fa', {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { challengeToken, otp },
    });
  }

  /** Révèle la clé affichée par l'étape du QR code (comme l'application). */
  async function revealSecret(page: Page): Promise<string> {
    await expect(page.getByTestId('totp-qr-code')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId('totp-secret')).toHaveCount(0);
    await page.getByTestId('totp-reveal-secret-button').click();
    const secret = (await page.getByTestId('totp-secret').innerText()).replace(
      /\s/g,
      '',
    );
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    return secret;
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

  test('first login: email code, then enrollment forced on /totp-setup, then the administration', async ({
    page,
  }) => {
    await createAdmin(admin, { totp: false });

    await submitPassword(page, admin.email, admin.password);
    await expect(page.getByTestId('two-factor-info')).toContainText(
      'par mail',
      { timeout: 10000 },
    );
    await enterTwoFactorCode(page, admin.email);
    await expect(page).toHaveURL('/totp-setup', { timeout: 10000 });

    // Ni les pages ni l'API d'administration avant l'activation.
    const refused = await page.request.get('/api/admin/users');
    expect(refused.status()).toBe(403);
    expect((await refused.json()).errorCode).toBe('TOTP_ENROLLMENT_REQUIRED');
    await page.goto('/user-infos');
    await expect(page).toHaveURL('/totp-setup', { timeout: 10000 });

    await page.getByTestId('totp-password-input').fill(admin.password);
    await page.getByTestId('totp-password-confirm-button').click();
    const secret = await revealSecret(page);
    await page
      .getByTestId('totp-code-input')
      .fill(await freshTotpCode(secret, null));
    await page.getByTestId('totp-code-confirm-button').click();

    await expect(page).toHaveURL('/admin', { timeout: 10000 });
    await expect(page.getByTestId('admin-page')).toBeVisible();
    expect(await getTwoFactorMethod(admin.email)).toBe('TOTP');
    expect(await getAuditLogs({ action: 'TOTP_ENABLED' })).toHaveLength(1);
    expect(await getSecurityNotices(admin.email)).toEqual(['TOTP_ENABLED']);

    await page.goto('/totp-setup');
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
  });

  test('login asks for the app code: no email, no resend, no backup code', async ({
    browser,
  }) => {
    await createAdmin();
    const page = await freshPage(browser);

    await submitPassword(page, admin.email, admin.password);
    await expect(page.getByTestId('two-factor-info')).toContainText(
      "application d'authentification",
      { timeout: 10000 },
    );
    await expect(page.getByTestId('two-factor-resend-button')).toHaveCount(0);
    await expect(page.getByTestId('two-factor-backup-toggle')).toHaveCount(0);

    await typeCode(page, await nextTotpCode(admin.email));
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
    expect(await countTwoFactorCodesSent(admin.email)).toBe(0);
    await page.context().close();
  });

  test('a code only works once (replay refused)', async ({ page }) => {
    await createAdmin();
    const first = await challenge(page);
    const second = await challenge(page);
    const code = await nextTotpCode(admin.email);

    expect((await verify(page, first, code)).ok()).toBe(true);

    const replay = await verify(page, second, code);
    expect(replay.status()).toBe(400);
    expect((await replay.json()).errorCode).toBe('INVALID_TOTP_CODE');
  });

  test('5 wrong codes put the account into login recovery; then password and app again', async ({
    page,
  }) => {
    await createAdmin();

    await submitPassword(page, admin.email, admin.password);
    for (let i = 0; i < 4; i++) {
      await typeCode(page, '000000');
      await expect(page.getByTestId('two-factor-error')).toBeVisible({
        timeout: 10000,
      });
    }
    await typeCode(page, '000000');

    await expect(page.getByTestId('login-recovery-code-form')).toBeVisible({
      timeout: 10000,
    });
    const recoveryCode = await getLatestLoginRecoveryCodeFromOutbox(
      admin.email,
    );
    await page.getByTestId('login-recovery-code-input').fill(recoveryCode!);
    await page.getByTestId('login-recovery-code-submit-button').click();
    await expect(page.getByTestId('login-info-alert')).toBeVisible({
      timeout: 10000,
    });
    expect((await getTotpState(admin.email))?.failedAttempts).toBe(0);

    await page.getByTestId('login-password-input').fill(admin.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page.getByTestId('two-factor-info')).toContainText(
      "application d'authentification",
      { timeout: 10000 },
    );
    await typeCode(page, await nextTotpCode(admin.email));
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
  });

  test('an admin replaces the app from "Mes infos": current code, then the new one', async ({
    page,
  }) => {
    await createAdmin();
    await loginAdminUi(page, admin.email, admin.password);
    const oldSecret = (await getTotpState(admin.email))!.secret;
    await page.goto('/user-infos');

    await expect(page.getByTestId('disable-totp-button')).toHaveCount(0);
    await page.getByTestId('replace-totp-button').click();
    await page.getByTestId('totp-password-input').fill(admin.password);
    await page.getByTestId('totp-current-code-input').fill('000000');
    await page.getByTestId('totp-password-confirm-button').click();
    await expect(page.getByTestId('settings-dialog-error')).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId('totp-password-input').fill(admin.password);
    await page
      .getByTestId('totp-current-code-input')
      .fill(await nextTotpCode(admin.email));
    await page.getByTestId('totp-password-confirm-button').click();
    const newSecret = await revealSecret(page);
    expect(newSecret).not.toBe(oldSecret);
    await page
      .getByTestId('totp-code-input')
      .fill(await freshTotpCode(newSecret, null));
    await page.getByTestId('totp-code-confirm-button').click();
    await expect(page.getByTestId('totp-replace-dialog')).toHaveCount(0, {
      timeout: 10000,
    });

    expect((await getTotpState(admin.email))!.secret).toBe(newSecret);
    expect(await getAuditLogs({ action: 'TOTP_REPLACED' })).toHaveLength(1);
    expect(await getSecurityNotices(admin.email)).toEqual(['TOTP_REPLACED']);

    // L'ancienne application ne sert plus.
    const old = await verify(
      page,
      await challenge(page),
      totpAt(oldSecret, currentStep()),
    );
    expect((await old.json()).errorCode).toBe('INVALID_TOTP_CODE');
  });

  test('a super admin resets the app of an admin with their password: sessions closed, mail sent, enrollment again; never their own', async ({
    page,
    browser,
  }) => {
    const colleague = {
      email: 'totp-colleague@example.com',
      password: 'ColleaguePassword123!',
      firstName: 'Carl',
      lastName: 'Collegue',
    };
    const self = await createAdmin(admin, { superAdmin: true });
    const other = await createAdmin(colleague);

    // Session déjà ouverte de l'admin dont le téléphone est perdu.
    const before = await freshPage(browser);
    await loginAdminUi(before, colleague.email, colleague.password);

    await loginAdminUi(page, admin.email, admin.password);

    const table = page.getByTestId('admin-table');
    await expect(table.getByTestId(`reset-totp-${other.id}`)).toBeVisible({
      timeout: 10000,
    });
    await expect(table.getByTestId(`reset-totp-${self.id}`)).toHaveCount(0);

    await table.getByTestId(`reset-totp-${other.id}`).click();
    await page.getByTestId('reset-totp-password-input').fill('wrong');
    await page.getByTestId('reset-totp-confirm-button').click();
    await expect(page.getByTestId('reset-totp-error')).toBeVisible({
      timeout: 10000,
    });
    expect(await getTwoFactorMethod(colleague.email)).toBe('TOTP');

    await page.getByTestId('reset-totp-password-input').fill(admin.password);
    await page.getByTestId('reset-totp-confirm-button').click();
    await expect(page.getByTestId('admin-notice')).toContainText(
      'nouvelle application',
      { timeout: 10000 },
    );
    await expect(table.getByTestId(`reset-totp-${other.id}`)).toHaveCount(0);
    expect(await getTwoFactorMethod(colleague.email)).toBe('EMAIL');
    expect(await getAuditLogs({ action: 'TOTP_RESET_BY_ADMIN' })).toHaveLength(
      1,
    );
    expect(await getSecurityNotices(colleague.email)).toEqual(['TOTP_RESET']);

    // Son ancienne session est fermée.
    expect((await before.request.get('/api/auth/me')).status()).toBe(401);
    await before.context().close();

    const own = await page.request.delete(`/api/admin/users/${self.id}/totp`, {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { password: admin.password },
    });
    expect(own.status()).toBe(403);
    expect((await own.json()).errorCode).toBe('CANNOT_RESET_OWN_TOTP');

    // L'admin réinitialisé : code par mail, puis activation forcée.
    const reset = await freshPage(browser);
    await submitPassword(reset, colleague.email, colleague.password);
    await enterTwoFactorCode(reset, colleague.email);
    await expect(reset).toHaveURL('/totp-setup', { timeout: 10000 });
    await reset.context().close();
  });

  test("an admin's device is trusted for 9 hours", async ({ page }) => {
    await createAdmin();
    await submitPassword(page, admin.email, admin.password);
    await typeCode(page, await secondFactorCode(admin.email));
    await expect(page).toHaveURL('/admin', { timeout: 10000 });

    const trust = (await page.context().cookies()).find(
      (c) => c.name === '__2fa-trust',
    );
    expect(trust).toBeDefined();
    const hours = (trust!.expires - Date.now() / 1000) / 3600;
    expect(hours).toBeGreaterThan(8.9);
    // Tolérance : horloges du conteneur et de la machine.
    expect(hours).toBeLessThan(9.05);
  });

  test('a user cannot enroll an app, and is not offered one', async ({
    page,
  }) => {
    const user = {
      email: 'totp-user@example.com',
      password: 'UserPassword123!',
      firstName: 'Ugo',
      lastName: 'User',
    };
    await createTestUser({
      ...user,
      password: await hashPassword(user.password),
    });
    await submitPassword(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.goto('/user-infos');
    await expect(page.getByTestId('two-factor-settings')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId('totp-section')).toHaveCount(0);

    const res = await page.request.post('/api/auth/two-factor/totp/setup', {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { password: user.password },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).errorCode).toBe('TOTP_ADMIN_ONLY');
  });
});
