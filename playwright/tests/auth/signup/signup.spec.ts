import { test, expect, type Page } from '@playwright/test';
import {
  cleanDatabase,
  getUserByEmail,
  getLatestOutboxEvent,
} from '../../helpers/db';
import {
  decodeOutboxPayload,
  isEncryptionEnabled,
} from '../../helpers/encryption';

test.describe('Signup', () => {
  const testUser = {
    email: 'test-signup@example.com',
    password: 'Password123!',
    firstName: 'Test',
    lastName: 'Signup',
    gender: 'MALE',
    birthdate: '1990-05-15',
  };

  test.beforeEach(async () => {
    await cleanDatabase();
  });

  test.afterEach(async () => {
    await cleanDatabase();
  });

  test('should signup successfully and redirect to login (no auto-login)', async ({
    page,
    context,
  }) => {
    // 1. Aller sur la page d'accueil et attendre que le CSRF token soit récupéré
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );

    // 2. Aller sur la page de signup et remplir le formulaire
    await page.goto('/signup');
    await expect(page.getByTestId('signup-form-title')).toContainText(
      'Inscription',
    );

    await page.getByTestId('signup-firstname-input').fill(testUser.firstName);
    await page.getByTestId('signup-lastname-input').fill(testUser.lastName);
    await page.getByTestId('signup-gender-select').click();
    await page
      .getByTestId(`signup-gender-${testUser.gender.toLowerCase()}`)
      .click();
    await page.getByTestId('signup-birthdate-input').fill(testUser.birthdate);
    await page.getByTestId('signup-email-input').fill(testUser.email);
    await page.getByTestId('signup-password-input').fill(testUser.password);

    // 3. Soumettre le formulaire
    await page.getByTestId('signup-submit-button').click();

    // 4. Redirection vers la saisie du code (pas /home : pas d'auto-login)
    await expect(page).toHaveURL(/\/verify-email#email=/);

    // 5. L'info « code envoyé » est affichée
    await expect(page.getByTestId('verify-email-info')).toBeVisible();

    // 6. Vérifier que le user est bien créé en base
    const userInDb = await getUserByEmail(testUser.email);
    expect(userInDb).toBeTruthy();
    expect(userInDb?.email).toBe(testUser.email);
    expect(userInDb?.firstName).toBe(testUser.firstName);
    expect(userInDb?.lastName).toBe(testUser.lastName);
    expect(userInDb?.role).toBe('USER');
    expect(userInDb?.gender).toBe(testUser.gender);
    // Date complète (déchiffrée par le helper) + mois en clair, TOUJOURS le 1er :
    // le vrai jour (15) n'apparaît jamais dans la colonne de statistiques.
    expect(userInDb?.birthdate).toBe(testUser.birthdate);
    expect(userInDb?.birthMonth?.toISOString()).toBe(
      '1990-05-01T00:00:00.000Z',
    );

    // 7. Aucun cookie de session ne doit être posé (pas d'auto-login)
    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === '__session');
    expect(sessionCookie).toBeUndefined();

    // 8. Un event outbox `USER_EMAIL_VERIFICATION_CODE` est créé avec le code plaintext.
    //    En env test, MAILER_ADAPTER=in-memory : le worker outbox traite l'event
    //    sans appel réseau. On lit l'event pour valider la création.
    const outboxEvent = await getLatestOutboxEvent(
      'USER_EMAIL_VERIFICATION_CODE',
    );
    expect(outboxEvent).toBeTruthy();
    // Le payload est chiffré au repos : ni l'email ni le code ne doivent apparaître en clair en DB.
    const rawPayload = JSON.stringify(outboxEvent!.payload);
    if (isEncryptionEnabled()) {
      expect(rawPayload).not.toContain(testUser.email);
      expect(rawPayload).not.toContain(testUser.firstName);
    }
    const payload = decodeOutboxPayload<{
      email: string;
      firstName: string;
      code: string;
    }>(outboxEvent!.payload);
    expect(payload.email).toBe(testUser.email);
    expect(payload.firstName).toBe(testUser.firstName);
    expect(payload.code).toMatch(/^\d{6}$/);

    // 9. Tenter de se connecter sans avoir vérifié l'email → refusé.
    await page.goto('/login');
    await page.fill('input[name="email"]', testUser.email);
    await page.fill('input[name="password"]', testUser.password);
    await page.click('button[type="submit"]');
    await expect(page.getByTestId('login-error-alert')).toBeVisible({
      timeout: 5000,
    });
    await expect(page.getByTestId('email-not-verified-block')).toBeVisible();
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('should not leak when email already exists', async ({ page }) => {
    // 0. Initialiser le CSRF token
    await page.goto('/');
    await page.waitForResponse(
      (response) =>
        response.url().includes('/api/csrf-token') && response.status() === 200,
    );

    // 1. Créer un user via signup
    await page.goto('/signup');
    await page.getByTestId('signup-firstname-input').fill(testUser.firstName);
    await page.getByTestId('signup-lastname-input').fill(testUser.lastName);
    await page.getByTestId('signup-gender-select').click();
    await page
      .getByTestId(`signup-gender-${testUser.gender.toLowerCase()}`)
      .click();
    await page.getByTestId('signup-birthdate-input').fill(testUser.birthdate);
    await page.getByTestId('signup-email-input').fill(testUser.email);
    await page.getByTestId('signup-password-input').fill(testUser.password);
    await page.getByTestId('signup-submit-button').click();
    await expect(page).toHaveURL(/\/verify-email#email=/);

    // 2. Tenter de re-signup avec le même email mais d'autres données
    await page.goto('/signup');
    await page.getByTestId('signup-firstname-input').fill('Another');
    await page.getByTestId('signup-lastname-input').fill('User');
    await page.getByTestId('signup-gender-select').click();
    await page.getByTestId('signup-gender-female').click();
    await page.getByTestId('signup-birthdate-input').fill('1995-10-20');
    await page.getByTestId('signup-email-input').fill(testUser.email);
    await page.getByTestId('signup-password-input').fill(testUser.password);
    await page.getByTestId('signup-submit-button').click();

    // 3. Réponse identique au premier signup : redirection vers la saisie du code
    await expect(page).toHaveURL(/\/verify-email#email=/);
    await expect(page.getByTestId('verify-email-info')).toBeVisible();

    // 4. Aucune erreur "email déjà utilisé" affichée (pas de leak)
    await expect(
      page.locator('text=/email.*déjà.*utilisé/i'),
    ).not.toBeVisible();

    // 5. Le user existant n'a pas été modifié (toujours les données du premier signup)
    const userInDb = await getUserByEmail(testUser.email);
    expect(userInDb?.firstName).toBe(testUser.firstName);
    expect(userInDb?.lastName).toBe(testUser.lastName);
  });

  test.describe('Form validation', () => {
    const PASSWORD_POLICY =
      'Le mot de passe doit contenir au moins 12 caractères, dont une majuscule, une minuscule, un chiffre et un caractère spécial.';

    let signupRequests: string[];

    test.beforeEach(async ({ page }) => {
      signupRequests = [];
      page.on('request', (request) => {
        if (request.url().endsWith('/api/auth/signup')) {
          signupRequests.push(request.method());
        }
      });

      // Le jeton CSRF est demandé une fois React actif sur la page : avant, un
      // clic enverrait le formulaire sans passer par la validation.
      const hydrated = page.waitForResponse('**/api/csrf-token');
      await page.goto('/signup');
      await hydrated;
    });

    async function fillForm(page: Page, values: typeof testUser) {
      await page.getByTestId('signup-firstname-input').fill(values.firstName);
      await page.getByTestId('signup-lastname-input').fill(values.lastName);
      await page.getByTestId('signup-gender-male').click();
      await page.getByTestId('signup-birthdate-input').fill(values.birthdate);
      await page.getByTestId('signup-email-input').fill(values.email);
      await page.getByTestId('signup-password-input').fill(values.password);
    }

    // La liste complète des messages : ni manquant, ni en trop.
    async function submitAndExpectErrors(page: Page, messages: string[]) {
      await page.getByTestId('signup-submit-button').click();

      await expect(page.getByTestId('signup-form').locator('p')).toHaveText(
        messages,
      );
      await expect(page).toHaveURL(/\/signup$/);
      expect(signupRequests).toEqual([]);
    }

    test('should explain every empty field, without calling the API', async ({
      page,
    }) => {
      await submitAndExpectErrors(page, [
        'Le prénom est requis',
        'Le nom est requis',
        'Le sexe est requis',
        'La date de naissance est requise',
        "Format d'email invalide",
        PASSWORD_POLICY,
      ]);
    });

    // Un seul champ incorrect à la fois, les autres étant valides.
    const invalidValues = [
      {
        label: 'an email without domain',
        field: 'email',
        value: 'test-signup@',
        message: "Format d'email invalide",
      },
      {
        label: 'an email without @',
        field: 'email',
        value: 'test-signup.example.com',
        message: "Format d'email invalide",
      },
      {
        label: 'a password one character too short',
        field: 'password',
        value: 'Password12!',
        message: PASSWORD_POLICY,
      },
      {
        label: 'a password without special character',
        field: 'password',
        value: 'Password1234',
        message: PASSWORD_POLICY,
      },
      {
        label: 'a birthdate in the future',
        field: 'birthdate',
        value: '2999-01-01',
        message: 'La date de naissance ne peut pas être dans le futur',
      },
    ] as const;

    for (const { label, field, value, message } of invalidValues) {
      test(`should refuse ${label}, without calling the API`, async ({
        page,
      }) => {
        await fillForm(page, { ...testUser, [field]: value });

        await submitAndExpectErrors(page, [message]);
      });
    }
  });

  test('should refuse a user under 15 and create nothing', async ({ page }) => {
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/csrf-token') && r.status() === 200,
    );
    await page.goto('/signup');

    const today = new Date();
    const young = `${today.getFullYear() - 10}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await page.getByTestId('signup-firstname-input').fill(testUser.firstName);
    await page.getByTestId('signup-lastname-input').fill(testUser.lastName);
    await page.getByTestId('signup-gender-male').click();
    await page.getByTestId('signup-birthdate-input').fill(young);
    await page.getByTestId('signup-email-input').fill('young-user@example.com');
    await page.getByTestId('signup-password-input').fill(testUser.password);
    await page.getByTestId('signup-submit-button').click();

    await expect(
      page.getByText('Vous devez avoir au moins 15 ans'),
    ).toBeVisible();
    expect(await getUserByEmail('young-user@example.com')).toBeNull();
  });
});
