import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  createTestAdmin,
  getUserByEmail,
  getAuditLogs,
  seedPreviousLogin,
  getOutboxEventsByType,
} from '../helpers/db';
import { loginViaApiWithTwoFactor } from '../helpers/auth';
import {
  hashPassword,
  decrypt,
  decodeOutboxPayload,
  isEncryptionEnabled,
} from '../helpers/encryption';
import { getCsrfToken } from '../helpers/csrf';

/**
 * Journal d'audit : vérifie en conditions réelles (back + Traefik + DB) que les
 * actions sont tracées, que l'IP n'est jamais en clair, que l'appareil est
 * reconnu d'une connexion à l'autre et que les lignes survivent à la
 * suppression du compte.
 */
test.describe('Audit log', () => {
  const user = {
    email: 'audit-user@example.com',
    password: 'UserPassword123!',
    firstName: 'Audit',
    lastName: 'User',
    gender: 'FEMALE' as const,
    birthdate: '1990-05-15',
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

  async function loginViaApi(
    page: import('@playwright/test').Page,
    password: string,
  ) {
    const csrf = await getCsrfToken(page);
    return page.request.post('/api/auth/login', {
      headers: { 'x-csrf-token': csrf },
      data: { email: user.email, password },
    });
  }

  test('a successful login records LOGIN_SUCCESS with an encrypted IP and a device hash', async ({
    page,
  }) => {
    const res = await loginViaApi(page, user.password);
    expect(res.status()).toBe(200);

    const dbUser = await getUserByEmail(user.email);
    const rows = await getAuditLogs({ action: 'LOGIN_SUCCESS' });
    expect(rows).toHaveLength(1);
    const row = rows[0];

    expect(row.actorUserId).toBe(dbUser!.id);
    expect(row.source).toBe('web');
    expect(row.ip).toBeTruthy();
    expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.deviceHash).toMatch(/^[0-9a-f]{64}$/);

    if (isEncryptionEnabled()) {
      // Jamais l'IP en clair en base : un chiffré versionné, déchiffrable avec la clé.
      expect(row.ip).toMatch(/^v1:/);
      expect(decrypt(row.ip!)).toMatch(/\d|:/);
    }

    // Le cookie d'appareil est posé en HttpOnly.
    const cookies = await page.context().cookies();
    const device = cookies.find((c) => c.name === '__device');
    expect(device?.httpOnly).toBe(true);
    expect(device?.value).toMatch(/^[0-9a-f]{64}$/);
  });

  test('the same browser keeps the same device hash across logins', async ({
    page,
  }) => {
    await loginViaApi(page, user.password);
    await loginViaApi(page, user.password);

    const rows = await getAuditLogs({ action: 'LOGIN_SUCCESS' });
    expect(rows).toHaveLength(2);
    expect(rows[0].deviceHash).toBe(rows[1].deviceHash);
    expect(rows[0].ipHash).toBe(rows[1].ipHash);
  });

  test('a failed login records LOGIN_FAILED without any user', async ({
    page,
  }) => {
    const res = await loginViaApi(page, 'WrongPassword123!');
    expect(res.status()).toBe(401);

    const rows = await getAuditLogs({ action: 'LOGIN_FAILED' });
    expect(rows).toHaveLength(1);
    expect(rows[0].actorUserId).toBeNull();
    expect(rows[0].ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await getAuditLogs({ action: 'LOGIN_SUCCESS' })).toHaveLength(0);
  });

  test('logout is recorded with the actor', async ({ page }) => {
    await loginViaApi(page, user.password);
    const csrf = await getCsrfToken(page);
    const res = await page.request.post('/api/auth/logout', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(res.status()).toBe(201);

    const dbUser = await getUserByEmail(user.email);
    const rows = await getAuditLogs({ action: 'LOGOUT' });
    expect(rows).toHaveLength(1);
    expect(rows[0].actorUserId).toBe(dbUser!.id);
  });

  test('audit rows survive the deletion of the account (no foreign key)', async ({
    page,
  }) => {
    await loginViaApi(page, user.password);
    const dbUser = await getUserByEmail(user.email);
    const csrf = await getCsrfToken(page);

    const del = await page.request.delete(`/api/users/${dbUser!.id}`, {
      headers: { 'x-csrf-token': csrf },
      data: { password: user.password },
    });
    expect(del.status()).toBe(204);
    expect(await getUserByEmail(user.email)).toBeNull();

    const rows = await getAuditLogs({ actorUserId: dbUser!.id });
    const actions = rows.map((r) => r.action);
    expect(actions).toContain('LOGIN_SUCCESS');
    expect(actions).toContain('ACCOUNT_DELETED');
    const deleted = rows.find((r) => r.action === 'ACCOUNT_DELETED');
    expect(deleted?.targetUserId).toBe(dbUser!.id);
  });

  test('an admin deleting another account is recorded with actor and target', async ({
    page,
  }) => {
    const admin = {
      email: 'audit-admin@example.com',
      password: 'AdminPassword123!',
      firstName: 'Audit',
      lastName: 'Admin',
    };
    await createTestAdmin({
      ...admin,
      password: await hashPassword(admin.password),
    });
    await loginViaApiWithTwoFactor(page, admin.email, admin.password);
    const adminDb = await getUserByEmail(admin.email);
    const target = await getUserByEmail(user.email);

    const csrf2 = await getCsrfToken(page);
    const del = await page.request.delete(`/api/users/${target!.id}`, {
      headers: { 'x-csrf-token': csrf2 },
      data: { password: admin.password },
    });
    expect(del.status()).toBe(204);

    const rows = await getAuditLogs({ action: 'ACCOUNT_DELETED' });
    expect(rows).toHaveLength(1);
    expect(rows[0].actorUserId).toBe(adminDb!.id);
    expect(rows[0].targetUserId).toBe(target!.id);
  });

  test.describe('new-device alert', () => {
    const NEW_DEVICE = 'USER_NEW_DEVICE_LOGIN';

    test('the very first login does not alert', async ({ page }) => {
      await loginViaApi(page, user.password);
      expect(await getOutboxEventsByType(NEW_DEVICE)).toHaveLength(0);
    });

    test('a login from a never-seen device and IP queues a mail to the user', async ({
      page,
    }) => {
      const dbUser = await getUserByEmail(user.email);
      await seedPreviousLogin(dbUser!.id);

      const res = await loginViaApi(page, user.password);
      expect(res.status()).toBe(200);

      const events = await getOutboxEventsByType(NEW_DEVICE);
      expect(events).toHaveLength(1);
      const payload = decodeOutboxPayload<{
        userId: string;
        email: string;
        source: string;
        ip?: string;
      }>(events[0].payload);
      expect(payload).toMatchObject({
        userId: dbUser!.id,
        email: user.email,
        source: 'web',
      });
      expect(payload.ip).toBeTruthy();

      const sent = await getAuditLogs({ action: 'NEW_DEVICE_ALERT_SENT' });
      expect(sent).toHaveLength(1);
      expect(sent[0].actorUserId).toBe(dbUser!.id);
    });

    test('logging in again from the same browser does not alert twice', async ({
      page,
    }) => {
      const dbUser = await getUserByEmail(user.email);
      await seedPreviousLogin(dbUser!.id);

      await loginViaApi(page, user.password);
      await loginViaApi(page, user.password);

      expect(await getOutboxEventsByType(NEW_DEVICE)).toHaveLength(1);
    });
  });
});
