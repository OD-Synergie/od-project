import { test, expect } from '@playwright/test';

test.describe('Error page', () => {
  test('displays the message stored by the error handler', async ({ page }) => {
    const message = 'Une erreur de test est survenue';
    await page.addInitScript(
      (m) => sessionStorage.setItem('flashError', m),
      message,
    );
    await page.goto('/error');

    await expect(page.getByText(message)).toBeVisible();
  });

  test('ignores a message forged in the query string', async ({ page }) => {
    const forged = 'Votre compte est compromis, appelez le 0800';
    await page.goto(`/error?message=${encodeURIComponent(forged)}`);

    await expect(page.getByText('Une erreur est survenue.')).toBeVisible();
    await expect(page.getByText(forged)).toHaveCount(0);
  });

  test('falls back to a default message without query param', async ({
    page,
  }) => {
    await page.goto('/error');
    // La page d'erreur reste fonctionnelle (message par défaut affiché).
    await expect(page.getByText('Une erreur est survenue.')).toBeVisible();
  });
});
