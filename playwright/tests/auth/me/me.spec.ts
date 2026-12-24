import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  getUserByEmail,
  getLatestEmailVerificationCodeFromOutbox,
} from '../../helpers/db';
import { getCsrfToken } from '../../helpers/csrf';

test.describe('Profile (/me)', () => {
  const testUser = {
    email: 'test-me@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Profile',
    gender: 'MALE',
    birthdate: '1990-05-15',
  };

  test.beforeEach(async () => {
    await cleanDatabase();
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  async function signupAndLogin(page: import('@playwright/test').Page) {
    // CSRF init
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );

    // Signup (sans auto-login)
    await page.goto('/signup');
    await page.getByTestId('signup-firstname-input').fill(testUser.firstName);
    await page.getByTestId('signup-lastname-input').fill(testUser.lastName);
    await page.getByTestId('signup-gender-select').click();
    await page
      .getByTestId(`signup-gender-${testUser.gender.toLowerCase()}`)
      .click();
    await page.getByTestId('signup-birthdate-input').fill(testUser.birthdate);
    await page.getByTestId('signup-email-input').fill(testUser.email);
    await page.getByTestId('signup-password-input').fill(testUser.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/verify-email#email=/);

    // Vérification email — récupère le code plaintext depuis l'outbox event
    // (créé en synchrone à la fin de la transaction signup).
    const code = await getLatestEmailVerificationCodeFromOutbox(testUser.email);
    if (!code) throw new Error('No verification code in outbox');
    // CSRF requis pour les routes mutantes (csrf-csrf double-submit).
    const csrfToken = await getCsrfToken(page);
    const verifyResponse = await page.request.post(
      '/api/auth/verify-email-code',
      {
        data: { email: testUser.email, code },
        headers: { 'x-csrf-token': csrfToken },
      },
    );
    expect(verifyResponse.status()).toBe(200);

    await page.goto('/login');
    // Login manuel
    await page.fill('input[name="email"]', testUser.email);
    await page.fill('input[name="password"]', testUser.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/home', { timeout: 5000 });
  }

  test('should return user profile when authenticated', async ({ page }) => {
    await signupAndLogin(page);

    // Vérifier que le user est bien en base
    const userInDb = await getUserByEmail(testUser.email);
    expect(userInDb).toBeTruthy();
    expect(userInDb?.id).toBeTruthy();

    // Appeler /api/auth/me
    const response = await page.request.get('/api/auth/me');
    expect(response.status()).toBe(200);
    const data = await response.json();

    expect(data.user).toBeTruthy();
    expect(data.user.id).toBe(userInDb?.id);
    expect(data.user.email).toBe(testUser.email);
    expect(data.user.firstName).toBe(testUser.firstName);
    expect(data.user.lastName).toBe(testUser.lastName);
    expect(data.user.role).toBe('USER');
    expect(data.user.password).toBeUndefined();

    const userStillInDb = await getUserByEmail(testUser.email);
    expect(userStillInDb).toBeTruthy();
    expect(userStillInDb?.id).toBe(userInDb?.id);
  });

  test('should return 401 when not authenticated', async ({ request }) => {
    const response = await request.get('/api/auth/me');
    expect(response.status()).toBe(401);
  });

  test('should return fresh user data from database', async ({ page }) => {
    await signupAndLogin(page);

    const response1 = await page.request.get('/api/auth/me');
    expect(response1.status()).toBe(200);
    const data1 = await response1.json();

    const userInDb = await getUserByEmail(testUser.email);
    expect(userInDb).toBeTruthy();

    const response2 = await page.request.get('/api/auth/me');
    expect(response2.status()).toBe(200);
    const data2 = await response2.json();

    expect(data2.user.id).toBe(data1.user.id);
    expect(data2.user.email).toBe(testUser.email);

    const finalUserInDb = await getUserByEmail(testUser.email);
    expect(finalUserInDb).toBeTruthy();
    expect(finalUserInDb?.id).toBe(userInDb?.id);
  });
});
