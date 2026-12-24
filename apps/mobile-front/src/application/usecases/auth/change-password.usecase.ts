import { changePassword } from '../../../infrastructure/api/auth.api';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

export interface ChangePasswordInput {
    currentPassword: string;
    newPassword: string;
    storage: SecureStoragePort;
}

/**
 * Use case : changement de mot de passe. Le serveur ferme toutes les sessions :
 * les jetons de la nouvelle remplacent les précédents, et l'appareil n'est plus
 * dispensé du second facteur.
 */
export async function changePasswordUseCase({
    currentPassword,
    newPassword,
    storage,
}: ChangePasswordInput): Promise<void> {
    const tokens = await changePassword(currentPassword, newPassword);
    await storage.setAccessToken(tokens.accessToken);
    await storage.setRefreshToken(tokens.refreshToken);
    await storage.clearTrustToken();
}
