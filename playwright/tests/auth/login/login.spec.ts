import { test, expect } from '@playwright/test';
import {
  cleanDatabase,
  createTestUser,
  getUserByEmail,
} from '../../helpers/db';
import { hashPassword } from '../../helpers/encryption';

test.describe('Login', () => {
  const testUser = {
    email: 'test-login@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Login',
    gender: 'MALE' as const,
    birthdate: '1990-05-15',
  };

  test.beforeEach(async ({ page }) => {
    // Nettoyer la base avant chaque test
    await cleanDatabase();

    // Créer le user directement en DB (plus rapide et indépendant du flow signup)
    const passwordHash = await hashPassword(testUser.password);
    await createTestUser({ ...testUser, password: passwordHash });

    // Initialiser le CSRF en visitant la page
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );
  });

  test.afterEach(async () => {
    // Nettoyer la base après chaque test
    await cleanDatabase();
  });

  test('should login successfully with valid credentials', async ({
    page,
    context,
  }) => {
    // 1. Aller sur la page de login
    await page.goto('/login');

    // 2. Attendre que la page soit chargée
    await expect(page.getByTestId('login-form-title')).toContainText(
      'Connexion',
    );

    // 3. Remplir le formulaire avec data-testid
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);

    // 4. Soumettre le formulaire
    await page.getByTestId('login-submit-button').click();

    // 5. Vérifier la redirection vers /home
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    // 6. Vérifier que le user existe toujours en base
    const userInDb = await getUserByEmail(testUser.email);
    expect(userInDb).toBeTruthy();
    expect(userInDb?.email).toBe(testUser.email);
    expect(userInDb?.firstName).toBe(testUser.firstName);
    expect(userInDb?.lastName).toBe(testUser.lastName);

    // 7. Vérifier que le cookie de session est présent
    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === '__session');
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.secure).toBe(true);

    // 8. Vérifier que le header affiche "Déconnexion" (user connecté)
    await expect(page.getByTestId('logout-button')).toBeVisible();
  });

  test('should not login with invalid credentials', async ({ page }) => {
    await page.goto('/login');

    // Essayer avec un mauvais mot de passe
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill('WrongPassword123!');
    await page.getByTestId('login-submit-button').click();

    // Vérifier qu'une erreur est affichée dans l'Alert et qu'on reste sur /login
    await expect(page.getByTestId('login-error-alert')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('text=/Identifiants invalides/i')).toBeVisible();
    await expect(page).toHaveURL('/login');
  });

  test('should not login with non-existent email', async ({ page }) => {
    await page.goto('/login');

    await page.getByTestId('login-email-input').fill('nonexistent@example.com');
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();

    // Vérifier qu'une erreur est affichée
    await expect(page.getByTestId('login-error-alert')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('text=/Identifiants invalides/i')).toBeVisible();
    await expect(page).toHaveURL('/login');
  });

  test('should validate form fields', async ({ page }) => {
    await page.goto('/login');

    // Soumettre sans remplir
    await page.getByTestId('login-submit-button').click();

    // Attendre que les erreurs de validation soient affichées
    await page.waitForTimeout(500);

    // Vérifier que les messages d'erreur de validation apparaissent dans les helperText
    await expect(page.locator("text=/Format d'email invalide/i")).toBeVisible();
    await expect(
      page.locator('text=/Le mot de passe est requis/i'),
    ).toBeVisible();
    // La politique de complexité ne s'applique qu'au choix du mot de passe.
    await expect(page.locator('text=/au moins 12 caractères/i')).toHaveCount(0);
  });

  test('should maintain session after page reload', async ({
    page,
    context,
  }) => {
    // Se connecter
    await page.goto('/login');
    await page.getByTestId('login-email-input').fill(testUser.email);
    await page.getByTestId('login-password-input').fill(testUser.password);
    await page.getByTestId('login-submit-button').click();
    await expect(page).toHaveURL('/home', { timeout: 10000 });

    // Recharger la page
    await page.reload();

    // Vérifier qu'on est toujours connecté
    await expect(page.getByTestId('logout-button')).toBeVisible();
    await expect(page).toHaveURL('/home');

    // Vérifier que le cookie est toujours là
    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === '__session');
    expect(sessionCookie).toBeTruthy();
  });
});
