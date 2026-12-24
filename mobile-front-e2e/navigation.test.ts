import { by, device, element, expect, waitFor } from 'detox';
import { cleanDatabase, createTestAdmin, disconnectPrisma } from './helpers/db';
import { setupAndroidPortForwarding } from './helpers/network';
import { enterTwoFactorCode } from './helpers/flows';

describe('Navigation', () => {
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

        // Login
        await element(by.id('login-email-input')).typeText('admin@test.com');
        await element(by.id('login-password-input')).typeText('Password123!');
        await element(by.id('login-submit-button')).tap();

        // Dismiss popup "Enregistrer le mot de passe" (iOS: "Plus tard", Android: divers)
        await device.disableSynchronization();
        await new Promise((r) => setTimeout(r, 2000));
        for (const label of [
            'Plus tard',
            'Not now',
            'Never',
            'No thanks',
            'OK',
        ]) {
            try {
                await element(by.text(label)).tap();
                break;
            } catch {
                /* pas trouvé */
            }
        }
        await device.enableSynchronization();

        // Un ADMIN est toujours soumis au second facteur : code de son application.
        await enterTwoFactorCode('admin@test.com');

        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(15000);
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    it('should navigate to profile', async () => {
        await element(by.id('home-profile-button')).tap();
        // Dismiss l'alerte "Erreur lors du chargement du profil" si présente
        try {
            await waitFor(element(by.text('OK')))
                .toBeVisible()
                .withTimeout(3000);
            await element(by.text('OK')).tap();
        } catch {
            // Pas d'alerte
        }
        await waitFor(element(by.id('profile-screen')))
            .toBeVisible()
            .withTimeout(5000);
    });

    it('should display profile information', async () => {
        await expect(element(by.id('profile-name'))).toBeVisible();
        // L'email peut avoir une largeur de 0 sur Android si l'API profil n'a pas repondu a temps
        await waitFor(element(by.id('profile-email')))
            .toBeVisible()
            .withTimeout(5000);
        await expect(element(by.id('profile-role'))).toBeVisible();
    });

    it('should logout and return to login', async () => {
        // Retour au Home
        if (device.getPlatform() === 'ios') {
            await element(by.label('Accueil').and(by.traits(['button'])))
                .atIndex(0)
                .tap();
        } else {
            await device.pressBack();
        }
        await waitFor(element(by.id('home-screen')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.id('home-logout-button')).tap();
        await waitFor(element(by.id('login-email-input')))
            .toBeVisible()
            .withTimeout(5000);
    });
});
