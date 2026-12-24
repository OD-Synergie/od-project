import { signin } from '../../../infrastructure/api/auth.api';
import type { LoginFormData } from '../../../schemas/auth.schema';
import type {
    CodeDelivery,
    TwoFactorMethod,
    UserProfile,
} from '../../../types/auth';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

export interface LoginInput {
    data: LoginFormData;
    storage: SecureStoragePort;
    onSuccess: (user: UserProfile) => Promise<UserProfile | null>;
}

/**
 * Session ouverte, ou second facteur exigé : code envoyé par mail, ou code de
 * l'application d'authentification (`method`).
 */
export type LoginOutcome =
    | { twoFactorRequired: false }
    | {
          twoFactorRequired: true;
          challengeToken: string;
          method: TwoFactorMethod;
          codeDelivery: CodeDelivery;
      };

/**
 * Use case : authentification de l'utilisateur.
 *
 * Envoie le jeton d'appareil de confiance s'il y en a un (dispense du second
 * facteur). Session ouverte : stocke les tokens et rafraîchit le profil.
 * Second facteur exigé : ne stocke rien et rend le jeton de défi, à présenter
 * avec le code (cf. `verifyTwoFactorUseCase`).
 */
export async function loginUseCase({
    data,
    storage,
    onSuccess,
}: LoginInput): Promise<LoginOutcome> {
    const trustToken = await storage.getTrustToken();
    const response = await signin(data, trustToken);
    if (response.twoFactorRequired) {
        return {
            twoFactorRequired: true,
            challengeToken: response.challengeToken,
            method: response.method,
            codeDelivery: response.codeDelivery ?? 'sent',
        };
    }
    await storage.setAccessToken(response.accessToken);
    await storage.setRefreshToken(response.refreshToken);
    await onSuccess(response.user);
    return { twoFactorRequired: false };
}
