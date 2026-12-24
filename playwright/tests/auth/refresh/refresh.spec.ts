import { test, expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  expireRefreshGracePeriod,
  getRefreshTokensByEmail,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';
import { getCsrfToken } from '../../helpers/csrf';

test.describe('Refresh token', () => {
  const testUser = {
    email: 'test-refresh@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Refresh',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  test.beforeEach(async ({ page }) => {
    await cleanDatabase();
    const passwordHash = await hashPassword(testUser.password);
    await createTestUser({ ...testUser, password: passwordHash });
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  async function login(page: Page) {
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });
  }

  async function refreshCookie(
    context: BrowserContext,
  ): Promise<string | undefined> {
    const cookies = await context.cookies();
    return cookies.find((c) => c.name === '__refresh')?.value;
  }

  test('rotates tokens: new refresh differs, old one revoked in DB', async ({
    page,
    context,
  }) => {
    await login(page);
    const v1 = await refreshCookie(context);
    expect(v1).toBeTruthy();

    const csrf = await getCsrfToken(page);
    const res = await page.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(res.status()).toBe(200);

    // Le cookie refresh a tourné.
    const v2 = await refreshCookie(context);
    expect(v2).toBeTruthy();
    expect(v2).not.toBe(v1);

    // En DB : 2 tokens, l'ancien révoqué, le nouveau actif.
    const tokens = await getRefreshTokensByEmail(testUser.email);
    expect(tokens.length).toBe(2);
    expect(tokens.filter((t) => t.revokedAt !== null).length).toBe(1);
    expect(tokens.filter((t) => t.revokedAt === null).length).toBe(1);
  });

  test('transparent refresh on expired access token keeps the session', async ({
    page,
    context,
  }) => {
    await login(page);

    // Simule l'expiration de l'access token : on supprime __session, on garde __refresh.
    await context.clearCookies({ name: '__session' });
    expect(await refreshCookie(context)).toBeTruthy();

    // Recharge /home : l'app appelle /me → 401 → l'intercepteur axios refresh
    // de façon transparente (file d'attente) → la session est conservée.
    await page.goto('/home');
    await expect(page.getByTestId('logout-button')).toBeVisible({
      timeout: 10000,
    });
    await expect(page).toHaveURL('/home');

    // Un nouveau __session a été reposé par le refresh.
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === '__session')).toBeTruthy();
  });

  test('a token rotated a moment ago is still accepted (two tabs, lost response)', async ({
    page,
    context,
  }) => {
    await login(page);
    const refreshTpl = (await context.cookies()).find(
      (c) => c.name === '__refresh',
    )!;
    const csrf = await getCsrfToken(page);
    const refresh = () =>
      page.request.post('/api/auth/refresh', {
        headers: { 'x-csrf-token': csrf },
      });
    expect((await refresh()).status()).toBe(200);

    await context.addCookies([refreshTpl]);
    expect((await refresh()).status()).toBe(200);
    expect((await page.request.get('/api/auth/me')).status()).toBe(200);
  });

  test('reuse of a rotated refresh token is detected and revokes the family', async ({
    page,
    context,
  }) => {
    await login(page);

    const all = await context.cookies();
    const refreshTpl = all.find((c) => c.name === '__refresh');
    expect(refreshTpl).toBeTruthy();
    const v1 = refreshTpl!.value;

    const csrf = await getCsrfToken(page);

    // Rotation normale V1 → V2.
    const ok = await page.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(ok.status()).toBe(200);
    const v2 = await refreshCookie(context);
    expect(v2).toBeTruthy();
    expect(v2).not.toBe(v1);

    // Rejoue l'ANCIEN token V1 après le délai de grâce (vol présumé) → rejeté.
    await expireRefreshGracePeriod(testUser.email);
    await context.addCookies([{ ...refreshTpl!, value: v1 }]);
    const reuse = await page.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(reuse.status()).toBe(401);

    // La famille entière est révoquée : même le V2 (pourtant légitime) est refusé.
    await context.addCookies([{ ...refreshTpl!, value: v2! }]);
    const family = await page.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(family.status()).toBe(401);

    const tokens = await getRefreshTokensByEmail(testUser.email);
    expect(tokens.every((t) => t.revokedAt !== null)).toBe(true);
  });

  test('refresh without a token returns 401', async ({ page }) => {
    // Pas de login : pas de cookie __refresh.
    const csrf = await getCsrfToken(page);
    const res = await page.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    expect(res.status()).toBe(401);
  });
});
