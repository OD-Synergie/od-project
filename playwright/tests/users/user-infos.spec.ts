import { test, expect } from '@playwright/test';
import { cleanDatabase, createTestUser } from '../helpers/db';
import { hashPassword } from '../helpers/encryption';

test.describe('User infos page', () => {
  const user = {
    email: 'infos-user@example.com',
    password: 'UserPassword123!',
    firstName: 'Info',
    lastName: 'Display',
    gender: 'MALE' as const,
    birthdate: '1988-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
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

  test('displays the authenticated user profile', async ({ page }) => {
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(user.email);
    await page.getByTestId('login-password-input').fill(user.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.goto('/user-infos');
    await expect(page.getByTestId('userinfos-page')).toBeVisible({
      timeout: 10000,
    });

    await expect(page.getByTestId('user-email')).toContainText(user.email);
    await expect(page.getByTestId('user-fullname')).toContainText(
      user.firstName,
    );
    await expect(page.getByTestId('user-fullname')).toContainText(
      user.lastName,
    );
    await expect(page.getByTestId('user-role')).toContainText('USER');
    await expect(page.getByTestId('user-gender')).toContainText('Homme'); // MALE
    await expect(page.getByTestId('user-birthdate')).toContainText(
      '15/05/1988',
    );
  });
});
