import { Page } from '@playwright/test';

/**
 * Récupère le token CSRF depuis les cookies de la page
 */
export async function getCsrfToken(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const csrfCookie = cookies.find((c) => c.name === '__Host-token');

  if (!csrfCookie) {
    throw new Error(
      'CSRF cookie not found. Available cookies: ' +
        cookies.map((c) => c.name).join(', '),
    );
  }

  return csrfCookie.value;
}

/**
 * Initialise le CSRF en visitant la page d'accueil
 */
export async function initializeCsrf(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForResponse(
    (response) =>
      response.url().includes('/api/csrf-token') && response.status() === 200,
  );
}
