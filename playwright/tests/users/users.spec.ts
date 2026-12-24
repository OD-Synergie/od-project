import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  createTestAdmin,
  getUserByEmail,
  getOutboxEventsByUserId,
} from '../helpers/db';
import { loginAdminUi } from '../helpers/auth';
import { hashPassword } from '../helpers/encryption';
import { getCsrfToken } from '../helpers/csrf';

test.describe('Users', () => {
  const admin = {
    email: 'users-admin@example.com',
    password: 'AdminPassword123!',
    firstName: 'Users',
    lastName: 'Admin',
  };
  const user = {
    email: 'users-user@example.com',
    password: 'UserPassword123!',
    firstName: 'Users',
    lastName: 'User',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };
  const user2 = {
    email: 'users-user2@example.com',
    password: 'UserPassword123!',
    firstName: 'Users',
    lastName: 'Second',
    gender: 'FEMALE' as const,
    birthdate: '1992-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    await createTestAdmin({
      ...admin,
      password: await hashPassword(admin.password),
    });
    await createTestUser({
      ...user,
      password: await hashPassword(user.password),
    });
    await createTestUser({
      ...user2,
      password: await hashPassword(user2.password),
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

  test('GET /api/users lists the accounts for an admin, with an exact email search', async ({
    page,
  }) => {
    await loginAdminUi(page, admin.email, admin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });

    const res = await page.request.get('/api/users');
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(data).toMatchObject({ total: 3, page: 1, pageSize: 50 });
    const emails = data.users.map((u: { email: string }) => u.email);
    expect(emails).toContain(user.email);
    expect(emails).toContain(user2.email);
    expect(emails).toContain(admin.email);

    const found = await page.request.post('/api/users/search', {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { email: user2.email },
    });
    expect(found.status()).toBe(200);
    const search = await found.json();
    expect(search.total).toBe(1);
    expect(search.users[0].email).toBe(user2.email);
  });

  test('GET /api/users is denied for a normal user (403)', async ({ page }) => {
    await loginUi(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    const res = await page.request.get('/api/users');
    expect(res.status()).toBe(403);
  });

  test('GET /api/users is denied for anonymous (401)', async ({ page }) => {
    const res = await page.request.get('/api/users');
    expect(res.status()).toBe(401);
  });

  test('GET /api/auth/me returns the profile infos', async ({ page }) => {
    await loginUi(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    const res = await page.request.get('/api/auth/me');
    expect(res.status()).toBe(200);
    const { userInfos } = (await res.json()).user;
    expect(userInfos.gender).toBe('MALE');
    // Date complète renvoyée en clair à son propriétaire (déchiffrée par le back).
    expect(userInfos.birthdate).toBe('1990-05-15');
    expect(userInfos).not.toHaveProperty('birthMonth');
    expect(userInfos.rgpdConsent).toBe(false);
  });

  test('GET /api/auth/me is denied for anonymous (401)', async ({ page }) => {
    const res = await page.request.get('/api/auth/me');
    expect(res.status()).toBe(401);
  });

  test('a user can delete their own account from the UI', async ({ page }) => {
    await loginUi(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.goto('/user-infos');
    await expect(page.getByTestId('userinfos-page')).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId('delete-account-button').click();
    await expect(page.getByTestId('delete-confirmation-dialog')).toBeVisible();
    // Sans mot de passe, la confirmation est désactivée.
    await expect(page.getByTestId('confirm-delete-button')).toBeDisabled();
    await page.getByTestId('delete-password-input').fill(user.password);
    await page.getByTestId('confirm-delete-button').click();

    // onSuccess → logout → redirection vers la connexion.
    await expect(page).toHaveURL(/\/login(\?|$)/, { timeout: 10000 });

    // Le user n'existe plus en DB.
    expect(await getUserByEmail(user.email)).toBeNull();
  });

  test('a wrong password in the delete dialog keeps the account and shows an error', async ({
    page,
  }) => {
    await loginUi(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    await page.goto('/user-infos');
    await expect(page.getByTestId('userinfos-page')).toBeVisible({
      timeout: 10000,
    });

    await page.getByTestId('delete-account-button').click();
    await page.getByTestId('delete-password-input').fill('Mauvais-mdp-1!');
    await page.getByTestId('confirm-delete-button').click();

    await expect(page.getByTestId('delete-error')).toHaveText(
      'Mot de passe incorrect',
    );
    await expect(page.getByTestId('delete-confirmation-dialog')).toBeVisible();
    expect(await getUserByEmail(user.email)).toBeTruthy();
  });

  test('a user changes their password: other sessions end, this one stays', async ({
    page,
    browser,
  }) => {
    const newPassword = 'NouveauMotDePasse1!';
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginUi(otherPage, user.email, user.password);
    await expect(otherPage).toHaveURL('/home', { timeout: 10000 });

    await loginUi(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
    await page.goto('/user-infos');

    const field = (name: string) =>
      page.getByTestId(`change-password-${name}-input`);
    await field('currentPassword').fill('Mauvais-mdp-1!');
    await field('newPassword').fill(newPassword);
    await field('confirmPassword').fill(newPassword);
    await page.getByTestId('change-password-submit').click();
    await expect(
      page.getByTestId('change-password-currentPassword-error'),
    ).toHaveText('Mot de passe incorrect');

    await field('currentPassword').fill(user.password);
    await page.getByTestId('change-password-submit').click();
    await expect(page.getByTestId('change-password-success')).toBeVisible();

    expect((await page.request.get('/api/auth/me')).status()).toBe(200);
    expect((await otherPage.request.get('/api/auth/me')).status()).toBe(401);
    await other.close();

    await page.context().clearCookies({ name: '__session' });
    await page.context().clearCookies({ name: '__refresh' });
    await loginUi(page, user.email, newPassword);
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  });

  test('an admin can delete a user (API)', async ({ page }) => {
    const target = await getUserByEmail(user2.email);
    expect(target).toBeTruthy();

    await loginAdminUi(page, admin.email, admin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });

    const csrf = await getCsrfToken(page);
    const res = await page.request.delete(`/api/users/${target!.id}`, {
      headers: { 'x-csrf-token': csrf },
      data: { password: admin.password },
    });
    expect(res.status()).toBe(204);
    expect(await getUserByEmail(user2.email)).toBeNull();
  });

  test('a non-admin cannot delete another user (403)', async ({ page }) => {
    const target = await getUserByEmail(user2.email);
    expect(target).toBeTruthy();

    await loginUi(page, user.email, user.password);
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    const csrf = await getCsrfToken(page);
    const res = await page.request.delete(`/api/users/${target!.id}`, {
      headers: { 'x-csrf-token': csrf },
      data: { password: user.password },
    });
    expect(res.status()).toBe(403);
    // La cible existe toujours.
    expect(await getUserByEmail(user2.email)).toBeTruthy();
  });

  test("deletion requires the ACTOR's password (API)", async ({ page }) => {
    const target = await getUserByEmail(user2.email);
    expect(target).toBeTruthy();

    await loginAdminUi(page, admin.email, admin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
    const csrf = await getCsrfToken(page);
    const url = `/api/users/${target!.id}`;

    // Mot de passe de la cible (et non de l'admin) : refusé.
    const wrong = await page.request.delete(url, {
      headers: { 'x-csrf-token': csrf },
      data: { password: user2.password },
    });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).errorCode).toBe('INVALID_PASSWORD');

    // Corps absent : validation Zod (400).
    const missing = await page.request.delete(url, {
      headers: { 'x-csrf-token': csrf },
    });
    expect(missing.status()).toBe(400);

    expect(await getUserByEmail(user2.email)).toBeTruthy();
  });

  test('the last admin cannot be deleted (409 LAST_ADMIN)', async ({
    page,
  }) => {
    const self = await getUserByEmail(admin.email);
    expect(self).toBeTruthy();

    await loginAdminUi(page, admin.email, admin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
    const csrf = await getCsrfToken(page);

    const res = await page.request.delete(`/api/users/${self!.id}`, {
      headers: { 'x-csrf-token': csrf },
      data: { password: admin.password },
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).errorCode).toBe('LAST_ADMIN');
    expect(await getUserByEmail(admin.email)).toBeTruthy();
  });

  test('an admin cannot delete another admin (403 ADMIN_ACCOUNT_PROTECTED)', async ({
    page,
  }) => {
    const admin2 = {
      email: 'users-admin2@example.com',
      password: 'AdminPassword456!',
      firstName: 'Second',
      lastName: 'Admin',
    };
    await createTestAdmin({
      ...admin2,
      password: await hashPassword(admin2.password),
    });
    const other = await getUserByEmail(admin2.email);
    expect(other).toBeTruthy();

    await loginAdminUi(page, admin.email, admin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
    const csrf = await getCsrfToken(page);

    const res = await page.request.delete(`/api/users/${other!.id}`, {
      headers: { 'x-csrf-token': csrf },
      data: { password: admin.password },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).errorCode).toBe('ADMIN_ACCOUNT_PROTECTED');
    expect(await getUserByEmail(admin2.email)).toBeTruthy();
  });

  test('deleting a user cascades (purges) its pending outbox events', async ({
    page,
  }) => {
    const csrf = await getCsrfToken(page);

    // Signup réel → crée le user + enqueue un event USER_EMAIL_VERIFICATION_CODE (PENDING).
    const newEmail = 'users-cascade@example.com';
    const signup = await page.request.post('/api/auth/signup', {
      headers: { 'x-csrf-token': csrf },
      data: {
        firstName: 'Cascade',
        lastName: 'Test',
        gender: 'MALE',
        birthdate: '1991-05-15',
        email: newEmail,
        password: 'Password123!',
      },
    });
    expect(signup.status()).toBe(201);

    const created = await getUserByEmail(newEmail);
    expect(created).toBeTruthy();
    // Un event outbox référence ce user.
    const before = await getOutboxEventsByUserId(created!.id);
    expect(before.length).toBeGreaterThanOrEqual(1);

    // L'admin supprime ce user.
    await loginAdminUi(page, admin.email, admin.password);
    await expect(page).toHaveURL('/admin', { timeout: 10000 });
    const adminCsrf = await getCsrfToken(page);
    const del = await page.request.delete(`/api/users/${created!.id}`, {
      headers: { 'x-csrf-token': adminCsrf },
      data: { password: admin.password },
    });
    expect(del.status()).toBe(204);

    // Les events outbox PENDING du user ont été purgés.
    const after = await getOutboxEventsByUserId(created!.id);
    expect(after.filter((e) => e.status === 'PENDING').length).toBe(0);
  });
});
