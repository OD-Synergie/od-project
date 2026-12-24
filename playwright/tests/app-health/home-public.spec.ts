import { test, expect } from '@playwright/test';

test.describe('Public home page', () => {
  test('is reachable without being logged in', async ({ page }) => {
    await page.goto('/home');

    await expect(page).toHaveURL('/home');
    await expect(page.getByTestId('home-page')).toBeVisible();
  });

  test('header offers login and signup to a visitor', async ({ page }) => {
    await page.goto('/home');

    await expect(page.getByTestId('header-login-button')).toBeVisible();
    await expect(page.getByTestId('header-signup-button')).toBeVisible();

    await page.getByTestId('header-login-button').click();
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('header signup button navigates to signup', async ({ page }) => {
    await page.goto('/home');
    await page.getByTestId('header-signup-button').click();
    await expect(page).toHaveURL(/\/signup(\?|$)/);
  });

  test('header is shown to a visitor on a mobile viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/home');

    await expect(page.getByTestId('app-header')).toBeVisible();
    await expect(page.getByTestId('header-login-button')).toBeVisible();
    await expect(page.getByTestId('header-signup-button')).toBeVisible();
  });
});
