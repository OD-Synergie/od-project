import { verifyTwoFactor } from '../../../infrastructure/api/auth.api';
import type { UserProfile } from '../../../types/auth';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

export interface VerifyTwoFactorInput {
    challengeToken: string;
    otp: string;
    storage: SecureStoragePort;
    onSuccess: (user: UserProfile) => Promise<UserProfile | null>;
}

/**
 * Use case : saisie du code du second facteur. Stocke les tokens de session
 * et le jeton d'appareil de confiance (dispense du code aux prochaines
 * connexions, tant qu'il est valide), puis rafraîchit le profil.
 */
export async function verifyTwoFactorUseCase({
    challengeToken,
    otp,
    storage,
    onSuccess,
}: VerifyTwoFactorInput): Promise<void> {
    const response = await verifyTwoFactor(challengeToken, otp);
    await storage.setAccessToken(response.accessToken);
    await storage.setRefreshToken(response.refreshToken);
    await storage.setTrustToken(response.trustToken);
    await onSuccess(response.user);
}
