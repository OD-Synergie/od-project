import { test, expect } from '@playwright/test';

test.describe('Landing page', () => {
  test('shows the welcome heading to a visitor', async ({ page }) => {
    await page.goto('/');

    await expect(
      page.getByRole('heading', { name: 'Bienvenue sur OD Project' }),
    ).toBeVisible();
  });

  test('header login button navigates to login', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByTestId('header-login-button')).toBeVisible();
    await page.getByTestId('header-login-button').click();
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('header signup button navigates to signup', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('header-signup-button').click();
    await expect(page).toHaveURL(/\/signup(\?|$)/);
  });
});
