import { api } from './axios';
import { getMe } from './auth.api';
import type { User, UserInfosResponse } from '../../types/auth';

export type { User, UserInfosResponse };

/**
 * Supprime un compte. `password` est celui de la personne connectée
 * (ré-authentification, y compris quand un admin supprime un autre compte).
 */
export async function deleteUser(
    userId: string,
    password: string,
): Promise<void> {
    await api.delete(`/users/${userId}`, { data: { password } });
}

export async function getMyInfos(): Promise<UserInfosResponse> {
    const user = await getMe();
    return { user };
}

export async function updateRgpdConsent(rgpdConsent: boolean): Promise<void> {
    await api.patch('/users/me/rgpd-consent', { rgpdConsent });
}
