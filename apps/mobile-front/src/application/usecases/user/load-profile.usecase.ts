import { getMyInfos } from '../../../infrastructure/api/users.api';
import type { UserProfile } from '../../../types/auth';

/**
 * Use case : charger le profil complet de l'utilisateur connecté
 */
export async function loadProfileUseCase(): Promise<UserProfile> {
    const { user } = await getMyInfos();
    return user;
}
