import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';

/** Marqueur « l'app a déjà été lancée sur cette installation ». */
export const INSTALL_MARKER_KEY = 'od:installed';

/**
 * Purge les jetons de session et le jeton d'appareil de confiance (second
 * facteur) au premier lancement d'une installation neuve.
 *
 * iOS conserve le trousseau (Keychain, où vivent les jetons) après la
 * désinstallation de l'app : sans cette purge, une réinstallation retrouverait
 * la session précédente, et la dispense de code du second facteur. Le
 * stockage d'AsyncStorage, lui, disparaît avec l'app : marqueur absent =
 * installation neuve → jetons effacés, puis marqueur posé. L'identifiant d'appareil est conservé (même appareil).
 *
 * AsyncStorage n'est pas chiffré : il ne contient que ce marqueur, jamais de
 * jeton ni de donnée sensible. Ne lève jamais : une panne du stockage ne doit
 * pas empêcher l'app de démarrer (elle démarre alors sans purger).
 */
export async function purgeTokensOnFreshInstall(
    storage: SecureStoragePort,
): Promise<void> {
    try {
        if (await AsyncStorage.getItem(INSTALL_MARKER_KEY)) return;
        await storage.clearTokens();
        await storage.clearTrustToken();
        await AsyncStorage.setItem(INSTALL_MARKER_KEY, '1');
    } catch {
        // Démarrage normal sans purge : cf. commentaire ci-dessus.
    }
}
