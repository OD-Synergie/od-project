import { test, expect, type Page } from '@playwright/test';
import {
  cleanDatabase,
  getLatestEmailVerificationCodeFromOutbox,
} from '../../helpers/db';

test.describe('Verify email (code à 6 chiffres)', () => {
  const testUser = {
    email: 'test-verify@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Verify',
    gender: 'MALE',
    birthdate: '1990-05-15',
  };

  test.beforeEach(async () => {
    await cleanDatabase();
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  async function initCsrf(page: Page) {
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
  }

  /** Inscrit `testUser` : atterrit sur /verify-email#email=… */
  async function signup(page: Page) {
    await page.goto('/signup');
    await page.getByTestId('signup-firstname-input').fill(testUser.firstName);
    await page.getByTestId('signup-lastname-input').fill(testUser.lastName);
    await page
      .getByTestId(`signup-gender-${testUser.gender.toLowerCase()}`)
      .click();
    await page.getByTestId('signup-birthdate-input').fill(testUser.birthdate);
    await page.getByTestId('signup-email-input').fill(testUser.email);
    await page.getByTestId('signup-password-input').fill(testUser.password);
    await page.getByTestId('signup-submit-button').click();
    await expect(page).toHaveURL(/\/verify-email#email=/);
  }

  async function submitCode(page: Page, code: string) {
    await page.getByTestId('verify-email-code-input').fill(code);
    await page.getByTestId('verify-email-submit-button').click();
  }

  /** Un code qui n'est surtout pas le bon. */
  function wrongCodeFor(code: string): string {
    return code === '000000' ? '111111' : '000000';
  }

  test('full flow: signup → saisie du code → login réussit', async ({
    page,
  }) => {
    await initCsrf(page);
    await signup(page);

    const code = await getLatestEmailVerificationCodeFromOutbox(testUser.email);
    expect(code).toMatch(/^\d{6}$/);

    await submitCode(page, code!);
    await expect(page.getByTestId('verify-email-success')).toBeVisible({
      timeout: 5000,
    });

    await page.getByTestId('verify-email-login-link').click();
    await expect(page).toHaveURL(/\/login(\?|$)/);

    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 5000 });
    await expect(page.getByTestId('logout-button')).toBeVisible();
  });

  test('un mauvais code affiche une erreur et ne vérifie pas le compte', async ({
    page,
  }) => {
    await initCsrf(page);
    await signup(page);
    const code = await getLatestEmailVerificationCodeFromOutbox(testUser.email);

    await submitCode(page, wrongCodeFor(code!));
    await expect(page.getByTestId('verify-email-error')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByTestId('verify-email-success')).not.toBeVisible();
  });

  test('3 mauvais essais invalident le code, même le bon code est refusé', async ({
    page,
  }) => {
    await initCsrf(page);
    await signup(page);
    const code = await getLatestEmailVerificationCodeFromOutbox(testUser.email);
    const wrong = wrongCodeFor(code!);

    for (let attempt = 0; attempt < 3; attempt++) {
      await submitCode(page, wrong);
      await expect(page.getByTestId('verify-email-error')).toBeVisible({
        timeout: 5000,
      });
    }

    // Le plafond est atteint : le BON code est désormais refusé.
    await submitCode(page, code!);
    await expect(page.getByTestId('verify-email-error')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByTestId('verify-email-success')).not.toBeVisible();
  });

  test('« Renvoyer un nouveau code » : nouveau code émis, ancien invalidé, nouveau accepté', async ({
    page,
  }) => {
    await initCsrf(page);
    await signup(page);
    const firstCode = await getLatestEmailVerificationCodeFromOutbox(
      testUser.email,
    );

    await page.getByTestId('resend-verification-code-button').click();
    await expect(
      page.getByTestId('resend-verification-code-confirmation'),
    ).toBeVisible({
      timeout: 5000,
    });

    // Laisse au back le temps d'enregistrer le nouvel event outbox.
    await expect
      .poll(
        async () => getLatestEmailVerificationCodeFromOutbox(testUser.email),
        {
          timeout: 5000,
        },
      )
      .not.toBe(firstCode);
    const secondCode = await getLatestEmailVerificationCodeFromOutbox(
      testUser.email,
    );
    expect(secondCode).toMatch(/^\d{6}$/);

    // L'ancien code est invalidé (sauf collision 1/1 000 000 : on s'en prémunit).
    if (firstCode !== secondCode) {
      await submitCode(page, firstCode!);
      await expect(page.getByTestId('verify-email-error')).toBeVisible({
        timeout: 5000,
      });
    }

    await submitCode(page, secondCode!);
    await expect(page.getByTestId('verify-email-success')).toBeVisible({
      timeout: 5000,
    });
  });

  test('login d’un compte non vérifié : le bloc mène à la saisie du code', async ({
    page,
  }) => {
    await initCsrf(page);
    await signup(page);

    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page.getByTestId('email-not-verified-block')).toBeVisible({
      timeout: 5000,
    });

    await page.getByTestId('email-not-verified-verify-link').click();
    await expect(page).toHaveURL(/\/verify-email#email=/);
    await expect(page.getByTestId('verify-email-code-input')).toBeVisible();
  });
});
