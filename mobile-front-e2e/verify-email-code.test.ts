import { by, device, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    createTestUser,
    getLatestEmailVerificationCodeFromOutbox,
    countEmailVerificationCodes,
    getUserByEmail,
    disconnectPrisma,
} from './helpers/db';
import { assertTrue } from './helpers/assert';
import { setupAndroidPortForwarding } from './helpers/network';

/**
 * Vérification d'email PAR CODE à 6 chiffres (app mobile sans site web public) :
 * écran natif VerifyEmailCodeScreen, avec un lien « Renvoyer un nouveau code ».
 * Le code est relu dans l'outbox, comme l'utilisateur le lirait dans son mail.
 *
 * Emails uniques par test : le limiteur de renvoi (1 demande/60 s par adresse) est
 * en mémoire du back, deux tests ne doivent pas se gêner.
 */
describe('Email verification by code', () => {
    const PASSWORD = 'Password123!';

    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    const uniqueEmail = (tag: string) => `verify-${tag}-${Date.now()}@test.com`;

    /** Dismiss la popup iOS "Enregistrer le mot de passe" si elle apparaît. */
    async function dismissIosSavePasswordPopup() {
        try {
            await device.disableSynchronization();
            await waitFor(element(by.label('Plus tard')))
                .toBeVisible()
                .withTimeout(3000);
            await element(by.label('Plus tard')).tap();
            await device.enableSynchronization();
        } catch {
            await device.enableSynchronization();
        }
    }

    /** Inscription via l'UI ; arrive sur l'écran de saisie du code. */
    async function signupViaUi(email: string) {
        await device.launchApp({ newInstance: true, delete: true });
        await element(by.id('login-signup-link')).tap();
        await waitFor(element(by.id('signup-firstname-input')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.id('signup-firstname-input')).replaceText('Jean');
        await element(by.id('signup-lastname-input')).replaceText('Dupont');
        await element(by.id('signup-birthdate-input')).replaceText(
            '1990-05-14',
        );
        await element(by.id('signup-gender-male')).tap();
        await element(by.id('signup-email-input')).replaceText(email);
        await element(by.id('signup-password-input')).replaceText(PASSWORD);
        await element(by.id('signup-password-input')).tapReturnKey();
        await element(by.id('signup-submit-button')).tap();
        await dismissIosSavePasswordPopup();
        await waitFor(element(by.id('verify-email-code-input')))
            .toBeVisible()
            .withTimeout(10000);
    }

    /** Attend qu'un code (différent de `previous`) soit disponible dans l'outbox. */
    async function waitForCode(
        email: string,
        previous?: string,
    ): Promise<string> {
        for (let i = 0; i < 30; i++) {
            const code = await getLatestEmailVerificationCodeFromOutbox(email);
            if (code && code !== previous) return code;
            await new Promise((r) => setTimeout(r, 500));
        }
        throw new Error(`Aucun nouveau code de vérification pour ${email}`);
    }

    async function enterCode(code: string) {
        await element(by.id('verify-email-code-input')).replaceText(code);
        await element(by.id('verify-email-code-submit-button')).tap();
    }

    it('signup opens the code screen; the right code verifies the account and the user can log in', async () => {
        const email = uniqueEmail('ok');
        await cleanDatabase();
        await signupViaUi(email);

        // Pas de site web : un code est parti par mail, l'écran de saisie est ouvert.
        await expect(element(by.id('verify-email-info'))).toBeVisible();
        const code = await waitForCode(email);
        assertTrue(
            /^\d{6}$/.test(code),
            `le code doit faire 6 chiffres (reçu "${code}")`,
        );
        assertTrue(
            (await getUserByEmail(email))?.emailVerifiedAt == null,
            'le compte ne doit pas être vérifié avant la saisie du code',
        );

        await enterCode(code);

        // Retour à Login avec le message de succès, puis connexion possible.
        await waitFor(element(by.id('login-info-message')))
            .toBeVisible()
            .withTimeout(10000);
        assertTrue(
            (await getUserByEmail(email))?.emailVerifiedAt != null,
            'emailVerifiedAt doit être renseigné en base après la saisie du code',
        );
        await element(by.id('login-email-input')).replaceText(email);
        await element(by.id('login-password-input')).replaceText(PASSWORD);
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();
        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);
    });

    it('a wrong code shows an error and keeps the account unverified; the right code still works', async () => {
        const email = uniqueEmail('wrong');
        await cleanDatabase();
        await signupViaUi(email);
        const code = await waitForCode(email);
        const wrong = code === '000000' ? '111111' : '000000';

        await enterCode(wrong);
        await waitFor(element(by.text('Erreur')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.label('OK')).atIndex(0).tap();
        await expect(element(by.id('verify-email-code-input'))).toBeVisible();
        assertTrue(
            (await getUserByEmail(email))?.emailVerifiedAt == null,
            'un mauvais code ne doit pas vérifier le compte',
        );

        // Un seul mauvais essai sur 3 : le bon code fonctionne toujours.
        await enterCode(code);
        await waitFor(element(by.id('login-info-message')))
            .toBeVisible()
            .withTimeout(10000);
    });

    it('"Renvoyer un nouveau code" issues a new code and invalidates the previous one', async () => {
        const email = uniqueEmail('resend');
        await cleanDatabase();
        await signupViaUi(email);
        const first = await waitForCode(email);
        assertTrue(
            (await countEmailVerificationCodes(email)) === 1,
            "un seul code doit être émis à l'inscription",
        );

        await element(by.id('resend-verification-code-button')).tap();
        await waitFor(element(by.id('resend-verification-code-confirmation')))
            .toBeVisible()
            .withTimeout(10000);

        // Un NOUVEAU code est émis (un second mail), différent du premier.
        const second = await waitForCode(email, first);
        assertTrue(
            second !== first,
            'le nouveau code doit différer du précédent',
        );
        assertTrue(
            (await countEmailVerificationCodes(email)) === 2,
            'le renvoi doit émettre exactement un second code',
        );

        // L'ancien code est invalidé : il est refusé.
        await enterCode(first);
        await waitFor(element(by.text('Erreur')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.label('OK')).atIndex(0).tap();
        assertTrue(
            (await getUserByEmail(email))?.emailVerifiedAt == null,
            "l'ancien code ne doit plus vérifier le compte",
        );

        // Le nouveau fonctionne.
        await enterCode(second);
        await waitFor(element(by.id('login-info-message')))
            .toBeVisible()
            .withTimeout(10000);
        assertTrue(
            (await getUserByEmail(email))?.emailVerifiedAt != null,
            'le nouveau code doit vérifier le compte',
        );
    });

    it('logging in with an unverified account opens the code screen', async () => {
        const email = uniqueEmail('login');
        await cleanDatabase();
        await createTestUser({
            email,
            password: PASSWORD,
            firstName: 'Non',
            lastName: 'Verifie',
            emailVerified: false,
        });

        await device.launchApp({ newInstance: true, delete: true });
        await element(by.id('login-email-input')).replaceText(email);
        await element(by.id('login-password-input')).replaceText(PASSWORD);
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();

        await waitFor(element(by.id('verify-email-code-input')))
            .toBeVisible()
            .withTimeout(10000);
        await expect(element(by.id('home-screen'))).not.toBeVisible();

        // Le compte n'a pas de code actif (créé sans signup) : « renvoyer » en émet un.
        await element(by.id('resend-verification-code-button')).tap();
        const code = await waitForCode(email);
        await enterCode(code);
        await waitFor(element(by.id('login-info-message')))
            .toBeVisible()
            .withTimeout(10000);
    });
});
