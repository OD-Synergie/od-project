import { loginWithCode } from '../../../infrastructure/api/auth.api';
import type { UserProfile } from '../../../types/auth';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

export interface LoginWithCodeInput {
    email: string;
    otp: string;
    storage: SecureStoragePort;
    onSuccess: (user: UserProfile) => Promise<UserProfile | null>;
}

/** Session ouverte, ou compte seulement débloqué. */
export type LoginWithCodeOutcome = { passwordLoginRequired: boolean };

/**
 * Use case : connexion via un code de récupération reçu par mail (compte
 * bloqué après trop d'échecs de mot de passe, cf. LOGIN_RECOVERY_REQUIRED).
 *
 * Sans second facteur, le code seul reconnecte : stocke les tokens et
 * rafraîchit le profil. Avec second facteur, le code ne fait que débloquer le
 * compte (`passwordLoginRequired`) : reconnexion par mot de passe puis code.
 */
export async function loginWithCodeUseCase({
    email,
    otp,
    storage,
    onSuccess,
}: LoginWithCodeInput): Promise<LoginWithCodeOutcome> {
    const response = await loginWithCode(email, otp);
    if (response.passwordLoginRequired) {
        return { passwordLoginRequired: true };
    }
    await storage.setAccessToken(response.accessToken);
    await storage.setRefreshToken(response.refreshToken);
    await onSuccess(response.user);
    return { passwordLoginRequired: false };
}
