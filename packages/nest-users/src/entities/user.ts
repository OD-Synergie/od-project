// Enums partagés via @od-project/shared (workspace).
import { Role, Gender } from '@od-project/shared';
export { Role, Gender };

/**
 * Méthode du second facteur (enum Prisma `TwoFactorMethod`) : `TOTP` pour un
 * administrateur qui utilise une application d'authentification, `EMAIL` sinon.
 */
export type TwoFactorMethod = 'EMAIL' | 'TOTP';

export interface UserInfos {
  userId: string;
  gender: Gender;
  /** Date de naissance complète `AAAA-MM-JJ` (déchiffrée). */
  birthdate: string;
  rgpdConsent: boolean;
}

/**
 * Vue publique d'un utilisateur — sûre à exposer au client.
 * Exclut les champs internes : isBlocked, tokenVersion.
 * Utilisé pour /me, /auth/login (réponse), etc.
 */
export interface UserPublic {
  readonly id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
}

/**
 * Vue complète interne — inclut les champs sensibles (isBlocked, tokenVersion).
 * Ne pas retourner directement aux endpoints publics. Utiliser UserPublic.
 * Les endpoints admin peuvent retourner User (visibilité complète sur les comptes).
 */
export interface User extends UserPublic {
  isBlocked: boolean;
  tokenVersion: number;
  /** Choix de l'utilisateur ; un ADMIN est soumis au second facteur quoi qu'il en soit. */
  twoFactorEnabled: boolean;
  twoFactorMethod: TwoFactorMethod;
  /** Super administrateur (cf. `User.isSuperAdmin` du schéma). */
  isSuperAdmin: boolean;
}

/**
 * Profil utilisateur complet avec rôle et informations personnelles
 * Composé dynamiquement en fonction du rôle
 */
export interface UserProfile extends UserPublic {
  userInfos: UserInfos | null; // Présent uniquement pour les USER, pas pour les ADMIN
}
