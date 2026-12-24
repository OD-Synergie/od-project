import { by, device, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    createTestUser,
    getUserInfosByEmail,
    blockUser,
    disconnectPrisma,
} from './helpers/db';
import { assertTrue } from './helpers/assert';
import { setupAndroidPortForwarding } from './helpers/network';

const user = {
    email: 'blocked@test.com',
    password: 'Password123!',
    firstName: 'Blocked',
    lastName: 'User',
};

/**
 * Blocage automatique après LOGIN_RECOVERY_THRESHOLD (3) échecs de mot de
 * passe. Le compte bascule
 * sur l'écran de code de récupération (LoginRecoveryCodeScreen) au lieu d'une
 * simple alerte "Erreur" — cf. login-recovery-code.test.ts pour le flow du
 * code lui-même.
 */
describe('Login - account blocking', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    it('blocks the account after 3 failed login attempts and shows the recovery code screen', async () => {
        await cleanDatabase();
        await createTestUser(user);
        await device.launchApp({ newInstance: true });

        await element(by.id('login-email-input')).typeText(user.email);
        await element(by.id('login-password-input')).typeText(
            'WrongPassword1!',
        );

        // 2 premiers échecs = identifiants invalides, chaque échec ouvre l'alerte
        // native "Erreur" qu'on referme avant de re-soumettre.
        for (let i = 0; i < 2; i++) {
            await element(by.id('login-submit-button')).tap();
            await waitFor(element(by.text('Erreur')))
                .toBeVisible()
                .withTimeout(5000);
            await element(by.label('OK')).atIndex(0).tap();
        }

        // Le 3e échec bascule en recovery : pas d'alerte, navigation directe
        // vers l'écran de code.
        await element(by.id('login-submit-button')).tap();
        await waitFor(element(by.id('login-recovery-code-input')))
            .toBeVisible()
            .withTimeout(5000);

        const infos = await getUserInfosByEmail(user.email);
        assertTrue(
            infos?.isBlocked === true,
            'le compte doit être bloqué après 3 échecs',
        );
    });

    it('rejects a blocked account even with the correct password, shows the recovery code screen', async () => {
        await cleanDatabase();
        await createTestUser(user);
        await blockUser(user.email);
        await device.launchApp({ newInstance: true });

        await element(by.id('login-email-input')).typeText(user.email);
        await element(by.id('login-password-input')).typeText(user.password);
        await element(by.id('login-submit-button')).tap();

        await waitFor(element(by.id('login-recovery-code-input')))
            .toBeVisible()
            .withTimeout(5000);
        await expect(
            element(by.id('login-recovery-required-alert')),
        ).toBeVisible();
        await expect(element(by.id('home-screen'))).not.toBeVisible();
    });
});
