import assert from 'node:assert';
import { by, device, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    createTestAdmin,
    disconnectPrisma,
    getAuditLogs,
} from './helpers/db';
import { setupAndroidPortForwarding } from './helpers/network';
import { enterTwoFactorCode } from './helpers/flows';

describe('Login', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
        await cleanDatabase();
        await createTestAdmin({
            email: 'admin@test.com',
            password: 'Password123!',
            firstName: 'Admin',
            lastName: 'Test',
        });
        await device.launchApp({ newInstance: true });
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    it('should display login screen', async () => {
        await expect(element(by.id('login-email-input'))).toBeVisible();
        await expect(element(by.id('login-password-input'))).toBeVisible();
        await expect(element(by.id('login-submit-button'))).toBeVisible();
    });

    it('should navigate to signup screen', async () => {
        await element(by.id('login-signup-link')).tap();
        await waitFor(element(by.id('signup-email-input')))
            .toBeVisible()
            .withTimeout(5000);
    });

    it('should show error with invalid credentials', async () => {
        await device.launchApp({ newInstance: true });
        await element(by.id('login-email-input')).typeText('wrong@test.com');
        await element(by.id('login-password-input')).typeText(
            'WrongPassword1!',
        );
        await element(by.id('login-submit-button')).tap();

        await waitFor(element(by.text('Erreur')))
            .toBeVisible()
            .withTimeout(5000);
    });

    it('should login with valid credentials', async () => {
        await device.launchApp({ newInstance: true });
        await element(by.id('login-email-input')).typeText('admin@test.com');
        await element(by.id('login-password-input')).typeText('Password123!');
        await element(by.id('login-submit-button')).tap();

        // Dismiss la popup iOS "Enregistrer le mot de passe" si elle apparaît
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

        // Un ADMIN est toujours soumis au second facteur : code de son application.
        await enterTwoFactorCode('admin@test.com');

        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(10000);
    });

    it('records the login in the audit log with the device id sent by the app', async () => {
        const rows = await getAuditLogs('LOGIN_SUCCESS');

        // `expect` est ici le matcher Detox : on utilise node:assert pour la base.
        assert.ok(
            rows.length > 0,
            'aucune ligne LOGIN_SUCCESS dans le journal',
        );
        const row = rows[rows.length - 1];
        assert.strictEqual(row.source, 'mobile');
        assert.match(row.ipHash ?? '', /^[0-9a-f]{64}$/);
        // X-Device-Id envoyé par l'app (UUID généré à la première utilisation).
        assert.match(row.deviceHash ?? '', /^[0-9a-f]{64}$/);
    });
});
