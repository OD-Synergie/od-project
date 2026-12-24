import { api } from './axios';
import { Role, type TwoFactorMethod } from '@typings/auth';

export interface Admin {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role.ADMIN;
  isBlocked: boolean;
  /** Compte créé mais pas encore activé par son propriétaire. */
  invitationPending?: boolean;
  /** `TOTP` : application d'authentification activée ; `EMAIL` : à activer. */
  twoFactorMethod?: TwoFactorMethod;
  /** Super administrateur : seul à gérer les admins, intouchable depuis le panel. */
  isSuperAdmin?: boolean;
}

export interface CreateAdminInput {
  firstName: string;
  lastName: string;
  email: string;
}

export async function getAllAdmins(): Promise<Admin[]> {
  const response = await api.get<{ admins: Admin[] }>('/admin/users');
  return response.data.admins;
}

/**
 * Crée un administrateur (super admin seulement). `password` est celui de
 * l'administrateur qui crée (`INVALID_PASSWORD` sinon), jamais celui du nouvel
 * admin : il le choisit après le code reçu par mail.
 */
export async function createAdmin(
  adminData: CreateAdminInput,
  password: string,
): Promise<Admin> {
  const response = await api.post<{ admin: Admin }>('/admin/users', {
    ...adminData,
    password,
  });
  return response.data.admin;
}

export async function unblockUser(userId: string): Promise<void> {
  await api.patch(`/admin/users/${userId}/unblock`);
}

export async function resendAdminInvitation(userId: string): Promise<void> {
  await api.post(`/admin/users/${userId}/invitation`);
}

/**
 * Révoque un administrateur (super admin seulement, avec son mot de passe) :
 * son compte est supprimé, il faut le réinviter pour lui rendre un accès.
 */
export async function revokeAdmin(
  userId: string,
  password: string,
): Promise<void> {
  await api.delete(`/admin/users/${userId}`, { data: { password } });
}

/**
 * Retire l'application d'authentification d'un AUTRE administrateur (téléphone
 * perdu, super admin seulement, avec son mot de passe) : ses sessions sont
 * fermées ; il se reconnecte par code mail puis doit en activer une nouvelle.
 */
export async function resetAdminTotp(
  userId: string,
  password: string,
): Promise<void> {
  await api.delete(`/admin/users/${userId}/totp`, { data: { password } });
}
