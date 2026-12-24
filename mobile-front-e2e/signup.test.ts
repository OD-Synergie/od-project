import { by, device, element, expect, waitFor } from 'detox';
import { cleanDatabase, disconnectPrisma } from './helpers/db';
import { setupAndroidPortForwarding } from './helpers/network';

describe('Signup', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
        await cleanDatabase();
        await device.launchApp({ newInstance: true });
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    beforeEach(async () => {
        await cleanDatabase();
        await device.launchApp({ newInstance: true, delete: true });
        // Naviguer vers signup
        await element(by.id('login-signup-link')).tap();
        await waitFor(element(by.id('signup-firstname-input')))
            .toBeVisible()
            .withTimeout(5000);
    });

    it('should display signup screen', async () => {
        await expect(element(by.id('signup-firstname-input'))).toBeVisible();
        await expect(element(by.id('signup-lastname-input'))).toBeVisible();
        await expect(element(by.id('signup-email-input'))).toBeVisible();
        await expect(element(by.id('signup-password-input'))).toBeVisible();
        await expect(element(by.id('signup-submit-button'))).toBeVisible();
    });

    it('should signup with valid data and open the verification-code screen', async () => {
        // replaceText au lieu de typeText : sur Android, les premieres frappes
        // sur firstname/lastname sont perdues pendant l'animation de montee du
        // clavier (typeText ok pour les champs suivants, mais on uniformise).
        await element(by.id('signup-firstname-input')).replaceText('Jean');
        await element(by.id('signup-lastname-input')).replaceText('Dupont');
        await element(by.id('signup-birthdate-input')).replaceText(
            '1990-05-14',
        );
        await element(by.id('signup-gender-male')).tap();
        await element(by.id('signup-email-input')).replaceText(
            `test-${Date.now()}@test.com`,
        );
        await element(by.id('signup-password-input')).replaceText(
            'Password123!',
        );
        await element(by.id('signup-password-input')).tapReturnKey();
        await element(by.id('signup-submit-button')).tap();

        // Dismiss popup iOS mot de passe si présente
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

        // Le back impose une vérification d'email avant le premier login (cf.
        // EmailVerificationService.assertVerified). Pas de site web public : l'app
        // ouvre l'écran de saisie du code à 6 chiffres reçu par mail, au lieu
        // d'auto-logger l'utilisateur (parcours complet : verify-email-code.test.ts).
        await waitFor(element(by.id('verify-email-code-input')))
            .toBeVisible()
            .withTimeout(10000);
        await expect(
            element(by.id('resend-verification-code-button')),
        ).toBeVisible();
    });

    it('should navigate back to login', async () => {
        await element(by.id('signup-login-link')).tap();
        await waitFor(element(by.id('login-email-input')))
            .toBeVisible()
            .withTimeout(5000);
    });
});
