import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  createTestAdmin,
  createTestUser,
  getAdminByEmail,
  getAuditLogs,
  getSecurityNotices,
  blockUser,
} from '../helpers/db';
import { loginAdminUi } from '../helpers/auth';
import { hashPassword } from '../helpers/encryption';
import { getCsrfToken } from '../helpers/csrf';

test.describe('Admin - Get All Admins', () => {
  const testAdmin = {
    email: 'admin-test@example.com',
    password: 'AdminPassword123!',
    firstName: 'Admin',
    lastName: 'Test',
  };

  const testUser = {
    email: 'user-test@example.com',
    password: 'UserPassword123!',
    firstName: 'User',
    lastName: 'Test',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();

    // Créer un admin hashé
    const hashedPasswordAdmin = await hashPassword(testAdmin.password);
    await createTestAdmin({ ...testAdmin, password: hashedPasswordAdmin });

    // Créer un user normal hashé
    const hashedPasswordUser = await hashPassword(testUser.password);
    await createTestUser({ ...testUser, password: hashedPasswordUser });

    // Initialiser le CSRF en visitant la page
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  test('should allow admin to view all admins', async ({ page }) => {
    // 1. Se connecter en tant qu'admin
    await loginAdminUi(page, testAdmin.email, testAdmin.password);

    // 2. Faire une requête API pour récupérer tous les admins
    const response = await page.request.get('/api/admin/users');
    expect(response.status()).toBe(200);

    const data = await response.json();
    expect(data.admins).toBeDefined();
    expect(Array.isArray(data.admins)).toBe(true);
    expect(data.admins.length).toBeGreaterThan(0);

    // Vérifier que l'admin créé est dans la liste
    const admin = data.admins.find((a: any) => a.email === testAdmin.email);
    expect(admin).toBeDefined();
    expect(admin.firstName).toBe(testAdmin.firstName);
    expect(admin.lastName).toBe(testAdmin.lastName);
    expect(admin.role).toBe('ADMIN');
  });

  test('should deny user from viewing admins', async ({ page }) => {
    // 1. Se connecter en tant qu'user normal
    await page.goto('/login');
    await page.fill('input[name="email"]', testUser.email);
    await page.fill('input[name="password"]', testUser.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    // 2. Tenter d'accéder à la liste des admins
    const response = await page.request.get('/api/admin/users');
    expect(response.status()).toBe(403); // Forbidden
  });

  test('should deny unauthenticated user from viewing admins', async ({
    page,
  }) => {
    // Tenter d'accéder sans être connecté
    const response = await page.request.get('/api/admin/users');
    expect(response.status()).toBe(401); // Unauthorized
  });
});

test.describe('Admin - Create Admin', () => {
  const testAdmin = {
    email: 'admin-creator@example.com',
    password: 'AdminPassword123!',
    firstName: 'Admin',
    lastName: 'Creator',
  };

  const testUser = {
    email: 'user-test@example.com',
    password: 'UserPassword123!',
    firstName: 'User',
    lastName: 'Test',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  const newAdmin = {
    firstName: 'New',
    lastName: 'Admin',
    email: 'newadmin@example.com',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();

    // Créer un super admin hashé (seul à créer des admins)
    const hashedPasswordAdmin = await hashPassword(testAdmin.password);
    await createTestAdmin({
      ...testAdmin,
      password: hashedPasswordAdmin,
      superAdmin: true,
    });

    // Créer un user normal hashé
    const hashedPasswordUser = await hashPassword(testUser.password);
    await createTestUser({ ...testUser, password: hashedPasswordUser });

    // Initialiser le CSRF
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  test('should allow a super admin to create another admin', async ({
    page,
  }) => {
    // 1. Se connecter en tant qu'admin
    await loginAdminUi(page, testAdmin.email, testAdmin.password);

    // 2. Récupérer le token CSRF
    const csrfToken = await getCsrfToken(page);

    // 3. Créer un nouvel admin via l'API
    const response = await page.request.post('/api/admin/users', {
      data: { ...newAdmin, password: testAdmin.password },
      headers: {
        'x-csrf-token': csrfToken,
      },
    });
    expect(response.status()).toBe(201);

    const data = await response.json();
    expect(data.admin).toBeDefined();
    expect(data.admin.email).toBe(newAdmin.email);
    expect(data.admin.firstName).toBe(newAdmin.firstName);
    expect(data.admin.lastName).toBe(newAdmin.lastName);
    expect(data.admin.role).toBe('ADMIN');

    // 4. Un mauvais mot de passe de l'acteur est refusé, sans rien créer
    const refused = await page.request.post('/api/admin/users', {
      data: { ...newAdmin, email: 'other@example.com', password: 'wrong' },
      headers: { 'x-csrf-token': await getCsrfToken(page) },
    });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).errorCode).toBe('INVALID_PASSWORD');
    expect(await getAdminByEmail('other@example.com')).toBeNull();

    // 5. Vérifier que l'admin a été créé en base
    const adminInDb = await getAdminByEmail(newAdmin.email);
    expect(adminInDb).toBeTruthy();
    expect(adminInDb?.email).toBe(newAdmin.email);
    expect(adminInDb?.role).toBe('ADMIN');
  });

  test('should deny an admin who is not a super admin', async ({ page }) => {
    const regular = {
      email: 'admin-regular@example.com',
      password: 'AdminPassword123!',
      firstName: 'Regular',
      lastName: 'Admin',
    };
    await createTestAdmin({
      ...regular,
      password: await hashPassword(regular.password),
    });
    await loginAdminUi(page, regular.email, regular.password);
    await expect(page.getByTestId('admin-read-only-notice')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId('add-admin-button')).toHaveCount(0);

    const response = await page.request.post('/api/admin/users', {
      data: { ...newAdmin, password: regular.password },
      headers: { 'x-csrf-token': await getCsrfToken(page) },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).errorCode).toBe('SUPER_ADMIN_REQUIRED');
    expect(await getAdminByEmail(newAdmin.email)).toBeNull();
  });

  test('should deny user from creating admin', async ({ page }) => {
    // 1. Se connecter en tant qu'user normal
    await page.goto('/login');
    await page.fill('input[name="email"]', testUser.email);
    await page.fill('input[name="password"]', testUser.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    // 2. Récupérer le token CSRF
    const csrfToken = await getCsrfToken(page);

    // 3. Tenter de créer un admin
    const response = await page.request.post('/api/admin/users', {
      data: newAdmin,
      headers: {
        'x-csrf-token': csrfToken,
      },
    });
    expect(response.status()).toBe(403); // Forbidden
  });

  test('should deny unauthenticated user from creating admin', async ({
    page,
  }) => {
    // Sans jeton CSRF : le middleware CSRF refuse avant tout (403), puis,
    // avec un jeton valide mais sans session, l'AuthGuard (401).
    const response = await page.request.post('/api/admin/users', {
      data: newAdmin,
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).errorCode).toBe('CSRF_INVALID');

    const withCsrf = await page.request.post('/api/admin/users', {
      data: newAdmin,
      headers: { 'x-csrf-token': await getCsrfToken(page) },
    });
    expect(withCsrf.status()).toBe(401);
  });
});

test.describe('Admin - Unblock Admin', () => {
  const testAdmin1 = {
    email: 'admin-unblocker@example.com',
    password: 'AdminPassword123!',
    firstName: 'Admin',
    lastName: 'Unblocker',
  };

  const testAdmin2 = {
    email: 'admin-blocked@example.com',
    password: 'AdminPassword123!',
    firstName: 'Admin',
    lastName: 'Blocked',
  };

  const testUser = {
    email: 'user-test@example.com',
    password: 'UserPassword123!',
    firstName: 'User',
    lastName: 'Test',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();

    // Créer deux admins (le premier super admin : seul à débloquer un admin)
    const hashedPasswordAdmin1 = await hashPassword(testAdmin1.password);
    await createTestAdmin({
      ...testAdmin1,
      password: hashedPasswordAdmin1,
      superAdmin: true,
    });

    const hashedPasswordAdmin2 = await hashPassword(testAdmin2.password);
    await createTestAdmin({ ...testAdmin2, password: hashedPasswordAdmin2 });

    // Bloquer le deuxième admin
    await blockUser(testAdmin2.email);

    // Créer un user normal
    const hashedPasswordUser = await hashPassword(testUser.password);
    await createTestUser({ ...testUser, password: hashedPasswordUser });

    // Initialiser le CSRF
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  test('should allow a super admin to unblock another admin', async ({
    page,
  }) => {
    // 1. Se connecter en tant qu'admin non bloqué
    await loginAdminUi(page, testAdmin1.email, testAdmin1.password);

    // 2. Vérifier que l'admin2 est bloqué
    const blockedAdminBefore = await getAdminByEmail(testAdmin2.email);
    expect(blockedAdminBefore?.isBlocked).toBe(true);

    // 3. Récupérer le token CSRF
    const csrfToken = await getCsrfToken(page);

    // 4. Débloquer l'admin via l'API
    const response = await page.request.patch(
      `/api/admin/users/${blockedAdminBefore!.id}/unblock`,
      {
        headers: {
          'x-csrf-token': csrfToken,
        },
      },
    );
    expect(response.status()).toBe(200);

    const data = await response.json();
    expect(data.message).toBe('Compte débloqué avec succès');

    // 5. Vérifier que l'admin est débloqué en base
    const unblockedAdmin = await getAdminByEmail(testAdmin2.email);
    expect(unblockedAdmin?.isBlocked).toBe(false);
    expect(await getSecurityNotices(testAdmin2.email)).toEqual([
      'ACCOUNT_UNBLOCKED_BY_ADMIN',
    ]);
  });

  test('should deny an admin who is not a super admin', async ({ page }) => {
    const regular = {
      email: 'admin-regular@example.com',
      password: 'AdminPassword123!',
      firstName: 'Regular',
      lastName: 'Admin',
    };
    await createTestAdmin({
      ...regular,
      password: await hashPassword(regular.password),
    });
    await loginAdminUi(page, regular.email, regular.password);
    const blockedAdmin = await getAdminByEmail(testAdmin2.email);

    const response = await page.request.patch(
      `/api/admin/users/${blockedAdmin!.id}/unblock`,
      { headers: { 'x-csrf-token': await getCsrfToken(page) } },
    );
    expect(response.status()).toBe(403);
    expect((await response.json()).errorCode).toBe('SUPER_ADMIN_REQUIRED');
    expect((await getAdminByEmail(testAdmin2.email))?.isBlocked).toBe(true);
  });

  test('should deny user from unblocking admin', async ({ page }) => {
    // 1. Se connecter en tant qu'user normal
    await page.goto('/login');
    await page.fill('input[name="email"]', testUser.email);
    await page.fill('input[name="password"]', testUser.password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    // 2. Récupérer l'ID de l'admin bloqué
    const blockedAdmin = await getAdminByEmail(testAdmin2.email);

    // 3. Récupérer le token CSRF
    const csrfToken = await getCsrfToken(page);

    // 4. Tenter de débloquer l'admin
    const response = await page.request.patch(
      `/api/admin/users/${blockedAdmin!.id}/unblock`,
      {
        headers: {
          'x-csrf-token': csrfToken,
        },
      },
    );
    expect(response.status()).toBe(403); // Forbidden
  });

  test('should deny unauthenticated user from unblocking admin', async ({
    page,
  }) => {
    // Récupérer l'ID de l'admin bloqué
    const blockedAdmin = await getAdminByEmail(testAdmin2.email);

    // Sans jeton CSRF : 403 CSRF_INVALID ; avec un jeton mais sans session : 401.
    const response = await page.request.patch(
      `/api/admin/users/${blockedAdmin!.id}/unblock`,
    );
    expect(response.status()).toBe(403);
    expect((await response.json()).errorCode).toBe('CSRF_INVALID');

    const withCsrf = await page.request.patch(
      `/api/admin/users/${blockedAdmin!.id}/unblock`,
      { headers: { 'x-csrf-token': await getCsrfToken(page) } },
    );
    expect(withCsrf.status()).toBe(401);
    expect((await getAdminByEmail(testAdmin2.email))?.isBlocked).toBe(true);
  });
});

test.describe('Admin - Super admin rights', () => {
  const superAdmin = {
    email: 'admin-super@example.com',
    password: 'AdminPassword123!',
    firstName: 'Sam',
    lastName: 'Super',
  };
  const otherSuper = {
    email: 'admin-super2@example.com',
    password: 'AdminPassword123!',
    firstName: 'Sue',
    lastName: 'Super',
  };
  const regular = {
    email: 'admin-regular@example.com',
    password: 'AdminPassword123!',
    firstName: 'Rita',
    lastName: 'Regular',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    for (const [data, isSuper] of [
      [superAdmin, true],
      [otherSuper, true],
      [regular, false],
    ] as const) {
      await createTestAdmin({
        ...data,
        password: await hashPassword(data.password),
        superAdmin: isSuper,
      });
    }
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  test('a super admin revokes an admin from the panel', async ({ page }) => {
    await loginAdminUi(page, superAdmin.email, superAdmin.password);
    const target = await getAdminByEmail(regular.email);
    const table = page.getByTestId('admin-table');

    await table.getByTestId(`revoke-admin-${target!.id}`).click();
    await expect(page.getByTestId('revoke-admin-dialog')).toContainText('Rita');

    // Mauvais mot de passe : refusé, le dialogue reste ouvert, rien n'est supprimé.
    await page.getByTestId('revoke-admin-password-input').fill('wrong');
    await page.getByTestId('revoke-admin-confirm-button').click();
    await expect(page.getByTestId('revoke-admin-error')).toBeVisible({
      timeout: 10000,
    });
    expect(await getAdminByEmail(regular.email)).not.toBeNull();

    await page
      .getByTestId('revoke-admin-password-input')
      .fill(superAdmin.password);
    await page.getByTestId('revoke-admin-confirm-button').click();

    await expect(page.getByTestId('admin-notice')).toContainText('révoqué', {
      timeout: 10000,
    });
    await expect(table.getByTestId(`admin-row-${target!.id}`)).toHaveCount(0);
    expect(await getAdminByEmail(regular.email)).toBeNull();
    expect(await getAuditLogs({ action: 'ADMIN_REVOKED' })).toHaveLength(1);
    // Le titulaire est prévenu par mail, même si son compte n'existe plus.
    expect(await getSecurityNotices(regular.email)).toEqual(['ADMIN_REVOKED']);
  });

  test('nobody acts on a super admin from the panel', async ({ page }) => {
    await loginAdminUi(page, superAdmin.email, superAdmin.password);
    const other = await getAdminByEmail(otherSuper.email);
    const table = page.getByTestId('admin-table');

    await expect(
      table
        .getByTestId(`admin-row-${other!.id}`)
        .getByTestId('admin-super-badge'),
    ).toBeVisible({ timeout: 10000 });
    await expect(table.getByTestId(`revoke-admin-${other!.id}`)).toHaveCount(0);

    const options = {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { password: superAdmin.password },
    };
    for (const res of [
      await page.request.delete(`/api/admin/users/${other!.id}`, options),
      await page.request.delete(`/api/admin/users/${other!.id}/totp`, options),
    ]) {
      expect(res.status()).toBe(403);
      expect((await res.json()).errorCode).toBe('CANNOT_ACT_ON_SUPER_ADMIN');
    }
    expect(await getAdminByEmail(otherSuper.email)).not.toBeNull();
  });

  test('an admin who is not a super admin can neither revoke nor reset an app', async ({
    page,
  }) => {
    await loginAdminUi(page, regular.email, regular.password);
    const target = await getAdminByEmail(superAdmin.email);
    await expect(page.getByTestId('admin-read-only-notice')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId(`revoke-admin-${target!.id}`)).toHaveCount(0);

    const options = {
      headers: { 'x-csrf-token': await getCsrfToken(page) },
      data: { password: regular.password },
    };
    for (const res of [
      await page.request.delete(`/api/admin/users/${target!.id}`, options),
      await page.request.delete(`/api/admin/users/${target!.id}/totp`, options),
    ]) {
      expect(res.status()).toBe(403);
      expect((await res.json()).errorCode).toBe('SUPER_ADMIN_REQUIRED');
    }
  });
});
