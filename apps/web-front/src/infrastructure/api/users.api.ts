import { api } from './axios';
import { User, UserProfile, Role } from '@typings/auth';
import { getMe } from './auth.api';

export type { User };

/** Ligne de la liste des utilisateurs (GET /users, ADMIN uniquement). */
export interface UserSummary extends User {
  role: Role;
  isBlocked: boolean;
}

export interface UserInfosResponse {
  user: UserProfile;
}

export interface UsersPageResult {
  users: UserSummary[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Une page de comptes, ou le compte à l'adresse exacte `email` (envoyée dans le
 * corps : une URL est journalisée par le reverse proxy).
 */
export async function getUsers({
  page,
  email,
}: {
  page: number;
  email?: string;
}): Promise<UsersPageResult> {
  const { data } = email
    ? await api.post<UsersPageResult>('/users/search', { email })
    : await api.get<UsersPageResult>('/users', { params: { page } });
  return data;
}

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
