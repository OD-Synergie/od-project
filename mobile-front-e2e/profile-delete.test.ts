import { by, element, waitFor } from 'detox';
import {
    cleanDatabase,
    createTestUser,
    getUserByEmail,
    disconnectPrisma,
} from './helpers/db';
import { assertNull, assertTrue } from './helpers/assert';
import { loginAs } from './helpers/flows';
import { setupAndroidPortForwarding } from './helpers/network';

const user = {
    email: 'delete-me@test.com',
    password: 'Password123!',
    firstName: 'Delete',
    lastName: 'Me',
};

// Le bouton est en bas du profil, sous les réglages de sécurité.
async function openDeleteDialog() {
    await waitFor(element(by.id('profile-delete-button')))
        .toBeVisible()
        .whileElement(by.id('profile-screen'))
        .scroll(200, 'down');
    await element(by.id('profile-delete-button')).tap();
}

describe('Profile - delete account', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    it('refuses a wrong password and keeps the account', async () => {
        await cleanDatabase();
        await createTestUser(user);
        await loginAs(user.email, user.password);

        await element(by.id('home-profile-button')).tap();
        await waitFor(element(by.id('profile-screen')))
            .toBeVisible()
            .withTimeout(5000);

        await openDeleteDialog();
        await waitFor(element(by.id('profile-delete-password-input')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.id('profile-delete-password-input')).replaceText(
            'Mauvais-mdp-1!',
        );
        await element(by.id('profile-delete-confirm-button')).tap();

        await waitFor(element(by.id('profile-delete-error')))
            .toBeVisible()
            .withTimeout(5000);
        assertTrue(
            (await getUserByEmail(user.email)) !== null,
            'le compte ne doit pas être supprimé',
        );
    });

    it('deletes the account and returns to the login screen', async () => {
        await cleanDatabase();
        await createTestUser(user);
        await loginAs(user.email, user.password);

        await element(by.id('home-profile-button')).tap();
        await waitFor(element(by.id('profile-screen')))
            .toBeVisible()
            .withTimeout(5000);

        // Ouvre le dialogue de confirmation, saisit le mot de passe puis confirme.
        await openDeleteDialog();
        await waitFor(element(by.id('profile-delete-password-input')))
            .toBeVisible()
            .withTimeout(5000);
        await element(by.id('profile-delete-password-input')).replaceText(
            user.password,
        );
        await element(by.id('profile-delete-confirm-button')).tap();

        // Déconnexion → retour à l'écran de login.
        await waitFor(element(by.id('login-submit-button')))
            .toBeVisible()
            .withTimeout(10000);

        // Le compte n'existe plus en base.
        assertNull(
            await getUserByEmail(user.email),
            'le compte doit être supprimé',
        );
    });
});
