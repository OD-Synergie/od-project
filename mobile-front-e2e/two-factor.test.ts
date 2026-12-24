import { by, device, element, expect, waitFor } from 'detox';
import {
    blockUser,
    cleanDatabase,
    createTestUser,
    disconnectPrisma,
    getLatestLoginRecoveryCodeFromOutbox,
    getLatestTwoFactorCodeFromOutbox,
    getSecurityNotices,
    isTwoFactorEnabled,
} from './helpers/db';
import { assertTrue } from './helpers/assert';
import { setupAndroidPortForwarding } from './helpers/network';
import {
    dismissIosSavePasswordPopup,
    enterTwoFactorCode,
} from './helpers/flows';

/**
 * Second facteur de connexion (code par mail après le mot de passe) : saisie,
 * mauvais code, appareil de confiance (jeton gardé dans le trousseau),
 * réglage dans le profil, récupération de connexion d'un compte protégé.
 */
/** Attend (5 s au plus) qu'une condition lue en base devienne vraie. */
async function waitUntil(
    condition: () => Promise<boolean>,
    message: string,
): Promise<void> {
    for (let i = 0; i < 25; i++) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assertTrue(false, message);
}

describe('Second facteur', () => {
    const user = {
        email: 'two-factor@test.com',
        password: 'Password123!',
        firstName: 'Deux',
        lastName: 'Facteurs',
    };

    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    async function submitPassword() {
        await device.launchApp({ newInstance: true });
        await element(by.id('login-email-input')).typeText(user.email);
        await element(by.id('login-password-input')).typeText(user.password);
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();
    }

    async function waitForHome() {
        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);
    }

    async function logout() {
        await element(by.id('home-logout-button')).tap();
        await waitFor(element(by.id('login-email-input')))
            .toBeVisible()
            .withTimeout(5000);
    }

    async function openProfile() {
        await element(by.id('home-profile-button')).tap();
        await waitFor(element(by.id('two-factor-section')))
            .toBeVisible()
            .whileElement(by.id('profile-screen'))
            .scroll(200, 'down');
    }

    async function backToHome() {
        if (device.getPlatform() === 'ios') {
            await element(by.label('Accueil').and(by.traits(['button'])))
                .atIndex(0)
                .tap();
        } else {
            await device.pressBack();
        }
        await waitForHome();
    }

    it('asks for the code after the password, refuses a wrong one, accepts the right one', async () => {
        await cleanDatabase();
        await createTestUser({ ...user, twoFactorEnabled: true });

        await submitPassword();
        await waitFor(element(by.id('two-factor-code-input')))
            .toBeVisible()
            .withTimeout(10000);

        const code = await getLatestTwoFactorCodeFromOutbox(user.email);
        assertTrue(!!code && /^\d{6}$/.test(code), 'un code doit être parti');
        const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');

        await element(by.id('two-factor-code-input')).typeText(wrong);
        await element(by.id('two-factor-submit-button')).tap();
        await waitFor(element(by.id('two-factor-error')))
            .toBeVisible()
            .withTimeout(5000);

        await element(by.id('two-factor-code-input')).clearText();
        await element(by.id('two-factor-code-input')).typeText(code!);
        await element(by.id('two-factor-submit-button')).tap();
        await waitForHome();
    });

    it('a trusted device logs in again without a code', async () => {
        await logout();

        await element(by.id('login-email-input')).typeText(user.email);
        await element(by.id('login-password-input')).typeText(user.password);
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();

        await waitForHome();
    });

    it('disabling from the profile requires the password, enabling asks for a code again', async () => {
        await openProfile();

        await element(by.id('two-factor-disabled-radio')).tap();
        await waitFor(element(by.id('two-factor-password-input')))
            .toBeVisible()
            .withTimeout(5000);
        // replaceText n'ouvre pas le clavier : sur Android, un clavier ouvert
        // absorbe le premier appui sur le bouton du dialogue (même procédé que
        // profile-delete.test.ts).
        await element(by.id('two-factor-password-input')).replaceText(
            user.password,
        );
        await element(by.id('two-factor-confirm-disable-button')).tap();
        await waitFor(element(by.id('two-factor-password-input')))
            .not.toBeVisible()
            .withTimeout(5000);
        const notices = await getSecurityNotices(user.email);
        assertTrue(
            notices.length === 1 && notices[0] === 'TWO_FACTOR_DISABLED',
            'le titulaire doit être prévenu de la désactivation',
        );

        assertTrue(
            !(await isTwoFactorEnabled(user.email)),
            'la désactivation doit être enregistrée',
        );

        // Réactivation : les dispenses ont été retirées à la désactivation, la
        // connexion suivante redemande un code.
        await element(by.id('two-factor-enabled-radio')).tap();
        await expect(element(by.id('two-factor-settings-error'))).not.toExist();
        await waitUntil(
            () => isTwoFactorEnabled(user.email),
            'la réactivation doit être enregistrée',
        );

        await backToHome();
        await logout();
        await submitPassword();
        await enterTwoFactorCode(user.email);
        await waitForHome();
    });

    it('a recovery code only unblocks a protected account: password then code follow', async () => {
        await cleanDatabase();
        await createTestUser({ ...user, twoFactorEnabled: true });
        await blockUser(user.email);

        await submitPassword();
        await waitFor(element(by.id('login-recovery-code-input')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.id('resend-login-code-button')).tap();
        await waitFor(element(by.id('resend-login-code-confirmation')))
            .toBeVisible()
            .withTimeout(5000);
        const recoveryCode = await getLatestLoginRecoveryCodeFromOutbox(
            user.email,
        );
        assertTrue(!!recoveryCode, 'un code de récupération doit être parti');

        await element(by.id('login-recovery-code-input')).typeText(
            recoveryCode!,
        );
        await element(by.id('login-recovery-code-submit-button')).tap();
        await waitFor(element(by.id('login-info-message')))
            .toBeVisible()
            .withTimeout(5000);

        // Retour sur l'écran de connexion déjà dans la pile : ses champs
        // gardent la saisie précédente (typeText ajoute au texte existant).
        await element(by.id('login-email-input')).clearText();
        await element(by.id('login-password-input')).clearText();
        await element(by.id('login-email-input')).typeText(user.email);
        await element(by.id('login-password-input')).typeText(user.password);
        await element(by.id('login-submit-button')).tap();
        await dismissIosSavePasswordPopup();
        await enterTwoFactorCode(user.email);
        await waitForHome();
    });
});
