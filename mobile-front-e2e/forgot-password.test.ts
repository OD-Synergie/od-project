import assert from 'node:assert';
import { by, device, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    getLatestPasswordResetCodeFromOutbox,
    exhaustPasswordResetCodes,
    getPasswordResetLinkReasons,
    createTestUser,
    disconnectPrisma,
} from './helpers/db';
import { setupAndroidPortForwarding } from './helpers/network';

describe('Forgot password', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
        await cleanDatabase();
        await createTestUser({
            email: 'forgot@test.com',
            password: 'Password123!',
            firstName: 'Fanny',
            lastName: 'Test',
        });
        await device.launchApp({ newInstance: true });
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    it('resets the password with the emailed code, then logs in', async () => {
        await element(by.id('login-forgot-password-link')).tap();
        await element(by.id('forgot-password-email-input')).typeText(
            'forgot@test.com\n',
        );
        await element(by.id('forgot-password-submit-button')).tap();

        await waitFor(element(by.id('reset-password-code-input')))
            .toBeVisible()
            .withTimeout(10000);
        const code =
            await getLatestPasswordResetCodeFromOutbox('forgot@test.com');
        assert.ok(code, 'aucun code de réinitialisation dans l’outbox');

        await element(by.id('reset-password-code-input')).typeText(`${code}\n`);
        await element(by.id('reset-password-new-password-input')).typeText(
            'NewPassword123!\n',
        );
        await element(by.id('reset-password-submit-button')).tap();

        await waitFor(element(by.id('login-email-input')))
            .toBeVisible()
            .withTimeout(10000);
        await element(by.id('login-email-input')).replaceText(
            'forgot@test.com',
        );
        await element(by.id('login-password-input')).typeText(
            'NewPassword123!\n',
        );
        await element(by.id('login-submit-button')).tap();
        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);
    });

    it('sends a reset link instead of a code once the daily quota of codes is reached', async () => {
        await createTestUser({
            email: 'forgot-quota@test.com',
            password: 'Password123!',
            firstName: 'Quentin',
            lastName: 'Quota',
        });
        await exhaustPasswordResetCodes('forgot-quota@test.com');
        // Le test précédent finit connecté : réinstallation (trousseau vidé).
        await device.launchApp({ delete: true, newInstance: true });
        await setupAndroidPortForwarding();

        await element(by.id('login-forgot-password-link')).tap();
        await element(by.id('forgot-password-email-input')).typeText(
            'forgot-quota@test.com\n',
        );
        await element(by.id('forgot-password-submit-button')).tap();

        // Même écran qu'avec un code (anti-énumération) ; il mentionne le lien.
        await waitFor(element(by.id('reset-password-info')))
            .toBeVisible()
            .withTimeout(10000);
        assert.strictEqual(
            await getLatestPasswordResetCodeFromOutbox('forgot-quota@test.com'),
            null,
            'aucun code ne doit partir au quota',
        );
        assert.deepStrictEqual(
            await getPasswordResetLinkReasons('forgot-quota@test.com'),
            ['code-quota'],
            'un lien de réinitialisation doit partir à la place',
        );
    });
});
