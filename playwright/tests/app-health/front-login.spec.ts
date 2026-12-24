import { test, expect } from '@playwright/test';

test('should visit login page and verify CSRF token', async ({
  page,
  context,
}) => {
  // Enregistrer le listener AVANT le goto pour ne pas rater la reponse CSRF
  const csrfPromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/csrf-token') && response.status() === 200,
  );
  // URL relative : cible le front via baseURL (mondomain.localhost, ou la
  // préprod via E2E_BASE_URL).
  await page.goto('/login');
  await expect(page).toHaveURL(/\/login(\?|$)/);
  await csrfPromise;

  const cookies = await context.cookies();
  const csrfTokenCookie = cookies.find((c) => c.name === '__Host-token');
  expect(csrfTokenCookie).toBeTruthy();
  expect(csrfTokenCookie?.value).toBeTruthy();
  expect(csrfTokenCookie?.httpOnly).toBe(false); // Doit être accessible en JS
  expect(csrfTokenCookie?.secure).toBe(true);
  expect(csrfTokenCookie?.sameSite).toBe('Lax');
});
