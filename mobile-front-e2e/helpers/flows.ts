import { by, device, element, waitFor } from 'detox';
import {
    getLatestTwoFactorCodeFromOutbox,
    getTwoFactorMethod,
    nextTotpCode,
} from './db';

/**
 * Code du second facteur de ce compte : celui de l'application
 * d'authentification (TOTP), sinon le dernier envoyé par mail (lu dans
 * l'outbox, le mailer est `in-memory` en E2E).
 */
export async function secondFactorCode(email: string): Promise<string> {
    if ((await getTwoFactorMethod(email)) === 'TOTP') {
        return nextTotpCode(email);
    }
    const code = await getLatestTwoFactorCodeFromOutbox(email);
    if (!code) throw new Error(`Aucun code de second facteur pour ${email}`);
    return code;
}

/** Referme la popup iOS "Enregistrer le mot de passe" si elle apparaît. */
export async function dismissIosSavePasswordPopup(): Promise<void> {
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

/**
 * Saisit le code du second facteur sur l'écran affiché après le mot de passe
 * (code par mail ou code TOTP, cf. `secondFactorCode`).
 */
export async function enterTwoFactorCode(email: string): Promise<void> {
    await waitFor(element(by.id('two-factor-code-input')))
        .toBeVisible()
        .withTimeout(10000);
    const code = await secondFactorCode(email);
    await element(by.id('two-factor-code-input')).typeText(code);
    await element(by.id('two-factor-submit-button')).tap();
}

/**
 * Flux de connexion réutilisable : relance l'app, saisit les identifiants,
 * referme la popup iOS "Enregistrer le mot de passe" si elle apparaît, saisit
 * le code du second facteur si le compte y est soumis (`twoFactor`, toujours
 * le cas d'un ADMIN), puis attend l'écran d'accueil.
 */
export async function loginAs(
    email: string,
    password: string,
    { twoFactor = false }: { twoFactor?: boolean } = {},
): Promise<void> {
    await device.launchApp({ newInstance: true });
    await element(by.id('login-email-input')).typeText(email);
    await element(by.id('login-password-input')).typeText(password);
    await element(by.id('login-submit-button')).tap();
    await dismissIosSavePasswordPopup();
    if (twoFactor) await enterTwoFactorCode(email);

    await waitFor(element(by.id('home-screen')))
        .toBeVisible()
        .withTimeout(10000);
}
