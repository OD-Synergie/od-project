import { by, element, expect, waitFor } from 'detox';
import {
    cleanDatabase,
    createTestUser,
    getUserInfosByEmail,
    disconnectPrisma,
} from './helpers/db';
import { assertTrue } from './helpers/assert';
import { loginAs } from './helpers/flows';
import { setupAndroidPortForwarding } from './helpers/network';

const user = {
    email: 'rgpd-banner@test.com',
    password: 'Password123!',
    firstName: 'Rgpd',
    lastName: 'Banner',
    rgpdConsent: false, // non consenti → la bannière globale doit apparaître
};

describe('RGPD consent banner (global)', () => {
    beforeAll(async () => {
        await setupAndroidPortForwarding();
    });

    afterAll(async () => {
        await cleanDatabase();
        await disconnectPrisma();
    });

    it('is shown on every screen until accepted, then persists consent', async () => {
        await cleanDatabase();
        await createTestUser(user);
        await loginAs(user.email, user.password);

        // Visible dès l'accueil (reveal différé ~500ms). On cible le bouton
        // (élément interactif) plutôt que le conteneur overlay, dont toBeVisible est
        // capricieux sous Detox.
        await waitFor(element(by.id('rgpd-accept-button')))
            .toBeVisible()
            .withTimeout(5000);

        // Toujours visible après navigation vers un autre écran → c'est global.
        await element(by.id('home-profile-button')).tap();
        await waitFor(element(by.id('profile-screen')))
            .toBeVisible()
            .withTimeout(5000);
        await expect(element(by.id('rgpd-accept-button'))).toBeVisible();

        // Accepter la fait disparaître.
        await element(by.id('rgpd-accept-button')).tap();
        await waitFor(element(by.id('rgpd-accept-button')))
            .not.toBeVisible()
            .withTimeout(5000);

        // Consentement persisté en base.
        const infos = await getUserInfosByEmail(user.email);
        assertTrue(
            infos?.rgpdConsent === true,
            'le consentement RGPD doit être enregistré',
        );
    });
});
