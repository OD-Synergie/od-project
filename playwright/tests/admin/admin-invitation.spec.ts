import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  createTestAdmin,
  disconnectPrisma,
  getLatestAdminInvitationCodeFromOutbox,
} from '../helpers/db';
import { loginAdminUi, enterTwoFactorCode } from '../helpers/auth';
import { hashPassword } from '../helpers/encryption';

test.describe('Admin - Invitation', () => {
  const admin = { email: 'inviter@example.com', password: 'Password123!' };
  const invited = {
    email: 'invited@example.com',
    password: 'Nouveau-Pass123!',
  };

  test.beforeAll(async () => {
    await cleanDatabase();
    await createTestAdmin({
      email: admin.email,
      password: await hashPassword(admin.password),
      firstName: 'Ada',
      lastName: 'Admin',
      superAdmin: true,
    });
  });

  test.afterAll(async () => {
    await cleanDatabase();
    await disconnectPrisma();
  });

  test('an invited admin enters the code, sets a password, signs in, then must enroll an app', async ({
    page,
    browser,
  }) => {
    await loginAdminUi(page, admin.email, admin.password);

    await page.getByTestId('add-admin-button').click();
    await page.getByTestId('admin-firstname-input').fill('Nina');
    await page.getByTestId('admin-lastname-input').fill('Invitee');
    await page.getByTestId('admin-email-input').fill(invited.email);
    await page.getByTestId('admin-actor-password-input').fill(admin.password);
    await page.getByTestId('submit-admin-button').click();
    await expect(
      page.getByTestId('admin-status-pending').first(),
    ).toBeAttached();

    const code = await getLatestAdminInvitationCodeFromOutbox(invited.email);
    expect(code).toMatch(/^\d{6}$/);

    // L'invité ouvre le lien du mail dans son propre navigateur
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const guest = await context.newPage();
    await guest.goto(
      `/admin-invitation#email=${encodeURIComponent(invited.email)}`,
    );
    await guest.getByTestId('admin-invitation-code-input').fill(code!);
    await guest.getByTestId('admin-invitation-submit-button').click();
    await guest.getByTestId('reset-password-new-input').fill(invited.password);
    await guest
      .getByTestId('reset-password-confirm-input')
      .fill(invited.password);
    await guest.getByTestId('reset-password-submit-button').click();
    await expect(guest.getByTestId('reset-password-success')).toBeVisible();

    await guest.getByTestId('reset-password-login-link').click();
    await guest.fill('input[name="email"]', invited.email);
    await guest.fill('input[name="password"]', invited.password);
    await guest.click('button[type="submit"]');
    // Première connexion : code par mail, puis activation forcée de l'application.
    await enterTwoFactorCode(guest, invited.email);
    await expect(guest).toHaveURL('/totp-setup', { timeout: 10000 });
    await expect(guest.getByTestId('totp-setup-intro')).toBeVisible();
    await context.close();
  });
});
