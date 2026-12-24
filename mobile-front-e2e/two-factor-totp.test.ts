import { by, device, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    countTwoFactorCodesSent,
    createTestAdmin,
    disconnectPrisma,
    getAuditLogs,
    getLatestLoginRecoveryCodeFromOutbox,
    nextTotpCode,
} from './helpers/db';
import { assertTrue } from './helpers/assert';
import { setupAndroidPortForwarding } from './helpers/network';
import {
    dismissIosSavePasswordPopup,
    enterTwoFactorCode,
} from './helpers/flows';

/**
 * Connexion d'un administrateur : application d'authentification (TOTP)
 * obligatoire, activée depuis le site web. Code de l'application (pas de code
 * de secours), blocage après 5 échecs, refus d'un admin qui ne l'a pas encore
 * activée. L'appareil n'est jamais encore de confiance : chaque test
 * réinstalle l'app (`delete: true` vide le trousseau).
 */
describe("Application d'authentification (TOTP)", () => {
    const admin = {
        email: 'totp-admin@test.com',
        password: 'Password123!',
        firstName: 'Tina',
        lastName: 'Totp',
    };

    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    beforeEach(async () => {
        await cleanDatabase();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    async function typePassword() {
        await device.launchApp({ delete: true, newInstance: true });
        await setupAndroidPortForwarding();
        await element(by.id('login-email-input')).typeText(admin.email);
        await element(by.id('login-password-input')).typeText(admin.password);
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();
    }

    async function submitPassword() {
        await typePassword();
        await waitFor(element(by.id('two-factor-code-input')))
            .toBeVisible()
            .withTimeout(10000);
    }

    /**
     * replaceText n'ouvre pas le clavier : sur Android, un clavier ouvert
     * absorbe le premier appui sur le bouton.
     */
    async function typeCode(code: string) {
        await element(by.id('two-factor-code-input')).replaceText(code);
        await element(by.id('two-factor-submit-button')).tap();
    }

    async function waitForHome() {
        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);
    }

    it('logs in with the app code: no email, no resend, no backup code', async () => {
        await createTestAdmin(admin);

        await submitPassword();
        await expect(element(by.id('two-factor-resend-button'))).not.toExist();
        await expect(element(by.id('two-factor-backup-toggle'))).not.toExist();

        await typeCode(await nextTotpCode(admin.email));
        await waitForHome();
        assertTrue(
            (await countTwoFactorCodesSent(admin.email)) === 0,
            'aucun code ne doit partir par mail pour un admin en TOTP',
        );
    });

    it('refuses an admin who has not enrolled an app yet: enable it on the website', async () => {
        await createTestAdmin({ ...admin, totp: false });

        await typePassword();
        await waitFor(element(by.id('login-totp-enrollment-message')))
            .toBeVisible()
            .withTimeout(10000);
        await expect(element(by.id('two-factor-code-input'))).not.toExist();
        assertTrue(
            (await countTwoFactorCodesSent(admin.email)) === 0,
            'aucun code ne doit partir par mail',
        );
        assertTrue(
            (await getAuditLogs('LOGIN_FAILED')).length === 1,
            'le refus doit être journalisé',
        );
    });

    it('5 wrong codes open the login recovery; then password and app again', async () => {
        await createTestAdmin(admin);

        await submitPassword();
        for (let i = 0; i < 4; i++) {
            await typeCode('000000');
            await waitFor(element(by.id('two-factor-error')))
                .toBeVisible()
                .withTimeout(5000);
        }
        await typeCode('000000');

        await waitFor(element(by.id('login-recovery-code-input')))
            .toBeVisible()
            .withTimeout(10000);
        const recoveryCode = await getLatestLoginRecoveryCodeFromOutbox(
            admin.email,
        );
        assertTrue(!!recoveryCode, 'un code de récupération doit être parti');
        await element(by.id('login-recovery-code-input')).replaceText(
            recoveryCode!,
        );
        await element(by.id('login-recovery-code-submit-button')).tap();
        await waitFor(element(by.id('login-info-message')))
            .toBeVisible()
            .withTimeout(5000);

        // Retour sur l'écran de connexion déjà dans la pile : ses champs
        // gardent la saisie précédente.
        await element(by.id('login-email-input')).replaceText(admin.email);
        await element(by.id('login-password-input')).replaceText(
            admin.password,
        );
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();
        await enterTwoFactorCode(admin.email);
        await waitForHome();
    });
});
