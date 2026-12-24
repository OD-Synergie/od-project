import { logoutApi } from '../../../infrastructure/api/auth.api';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

export interface LogoutInput {
    storage: SecureStoragePort;
}

/**
 * Use case : déconnexion de l'utilisateur
 * Appelle le backend puis supprime les tokens locaux
 */
export async function logoutUseCase({ storage }: LogoutInput): Promise<void> {
    try {
        await logoutApi();
    } finally {
        await storage.clearTokens();
    }
}
