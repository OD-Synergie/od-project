import { by, device, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    createTestUser,
    getUserInfosByEmail,
    getLatestLoginRecoveryCodeFromOutbox,
    disconnectPrisma,
} from './helpers/db';
import { assertTrue } from './helpers/assert';
import { setupAndroidPortForwarding } from './helpers/network';

/**
 * Récupération de connexion par code email, self-service, après
 * LOGIN_RECOVERY_THRESHOLD (3) échecs de mot de passe. Écran natif dédié
 * (LoginRecoveryCodeScreen), contrairement à verify-email/reset-password qui
 * n'ont pas d'équivalent mobile (lien mail → front web).
 */
describe('Login recovery by code', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    /** Déclenche le seuil (3 échecs) via l'UI, referme les 2 alertes intermédiaires. */
    async function triggerRecovery(email: string, wrongPassword: string) {
        await device.launchApp({ newInstance: true });
        await element(by.id('login-email-input')).typeText(email);
        await element(by.id('login-password-input')).typeText(wrongPassword);

        for (let i = 0; i < 2; i++) {
            await element(by.id('login-submit-button')).tap();
            await waitFor(element(by.text('Erreur')))
                .toBeVisible()
                .withTimeout(5000);
            await element(by.label('OK')).atIndex(0).tap();
        }
        await element(by.id('login-submit-button')).tap();
        await waitFor(element(by.id('login-recovery-code-input')))
            .toBeVisible()
            .withTimeout(5000);
    }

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

    it('3 failed attempts issue a code, entering it logs in and unblocks the account', async () => {
        const testUser = {
            email: 'recovery-success@test.com',
            password: 'Password123!',
            firstName: 'Recovery',
            lastName: 'Success',
        };
        await cleanDatabase();
        await createTestUser(testUser);

        await triggerRecovery(testUser.email, 'WrongPassword1!');

        const otp = await getLatestLoginRecoveryCodeFromOutbox(testUser.email);
        assertTrue(
            !!otp && /^\d{6}$/.test(otp),
            'un code à 6 chiffres doit avoir été émis',
        );

        await element(by.id('login-recovery-code-input')).typeText(otp!);
        await element(by.id('login-recovery-code-submit-button')).tap();
        await dismissIosSavePasswordPopup();

        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);

        const infos = await getUserInfosByEmail(testUser.email);
        assertTrue(
            infos?.isBlocked === false,
            'le compte doit être débloqué après le code',
        );
    });

    it('resend code: the new code works, the previous one is invalidated', async () => {
        const testUser = {
            email: 'recovery-resend@test.com',
            password: 'Password123!',
            firstName: 'Recovery',
            lastName: 'Resend',
        };
        await cleanDatabase();
        await createTestUser(testUser);

        await triggerRecovery(testUser.email, 'WrongPassword1!');

        const firstOtp = await getLatestLoginRecoveryCodeFromOutbox(
            testUser.email,
        );
        assertTrue(!!firstOtp, 'un premier code doit avoir été émis');

        await element(by.id('resend-login-code-button')).tap();
        await waitFor(element(by.id('resend-login-code-confirmation')))
            .toBeVisible()
            .withTimeout(5000);

        const secondOtp = await getLatestLoginRecoveryCodeFromOutbox(
            testUser.email,
        );
        assertTrue(
            !!secondOtp && secondOtp !== firstOtp,
            'le renvoi doit émettre un nouveau code',
        );

        // L'ancien code est désormais invalide.
        await element(by.id('login-recovery-code-input')).typeText(firstOtp!);
        await element(by.id('login-recovery-code-submit-button')).tap();
        await waitFor(element(by.text('Erreur')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.label('OK')).atIndex(0).tap();

        // Le nouveau code, lui, fonctionne (clearText : typeText ajoute au texte
        // existant, le champ contient encore firstOtp après l'échec précédent).
        await element(by.id('login-recovery-code-input')).clearText();
        await element(by.id('login-recovery-code-input')).typeText(secondOtp!);
        await element(by.id('login-recovery-code-submit-button')).tap();
        await dismissIosSavePasswordPopup();
        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);
    });

    it('wrong code shows an error and does not log in', async () => {
        const testUser = {
            email: 'recovery-wrong-code@test.com',
            password: 'Password123!',
            firstName: 'Recovery',
            lastName: 'WrongCode',
        };
        await cleanDatabase();
        await createTestUser(testUser);

        await triggerRecovery(testUser.email, 'WrongPassword1!');

        await element(by.id('login-recovery-code-input')).typeText('000000');
        await element(by.id('login-recovery-code-submit-button')).tap();

        await waitFor(element(by.text('Erreur')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.label('OK')).atIndex(0).tap();
        await expect(element(by.id('home-screen'))).not.toBeVisible();

        const infos = await getUserInfosByEmail(testUser.email);
        assertTrue(
            infos?.isBlocked === true,
            'le compte doit rester bloqué après un code invalide',
        );
    });
});
