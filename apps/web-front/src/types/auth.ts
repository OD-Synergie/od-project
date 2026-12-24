// Enums partagés via @od-project/shared (workspace).
import { Role, Gender } from '@od-project/shared';
export { Role, Gender };

/**
 * Méthode du second facteur : code par mail, ou application d'authentification
 * (TOTP, administrateurs seulement).
 */
export type TwoFactorMethod = 'EMAIL' | 'TOTP';

/**
 * Méthode EMAIL : code envoyé, déjà envoyé et encore valable (rien de nouveau
 * n'est parti), ou plafond quotidien atteint (rien n'est parti).
 */
export type CodeDelivery = 'sent' | 'already-sent' | 'quota-reached';

/**
 * User de base (sans roles ni userInfos)
 * Utilisé pour les contextes où on n'a besoin que des infos basiques
 */
export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

/**
 * Informations utilisateur spécifiques (genre, date de naissance)
 */
export interface UserInfos {
  userId: string;
  gender: Gender;
  birthdate: string; // AAAA-MM-JJ
  rgpdConsent: boolean;
}

/**
 * Profil utilisateur complet avec role et userInfos
 * Retourné par GET /auth/me
 */
export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  userInfos?: UserInfos; // Optionnel, présent uniquement pour les USER
  /** Second facteur exigé à la connexion (toujours vrai pour un ADMIN). */
  twoFactorEnabled?: boolean;
  /** Vrai pour un ADMIN : le second facteur ne peut pas être désactivé. */
  twoFactorMandatory?: boolean;
  /** Méthode appliquée à la connexion. */
  twoFactorMethod?: TwoFactorMethod;
  /** Administrateur qui doit activer son application (page `/totp-setup`). */
  totpEnrollmentRequired?: boolean;
  /** Super administrateur : seul à gérer les autres admins. */
  isSuperAdmin?: boolean;
}

/**
 * Réponse de POST /auth/login : session ouverte (`user`), ou second facteur
 * exigé, à saisir avec `challengeToken` : code parti par mail (`EMAIL`) ou
 * affiché par l'application d'authentification (`TOTP`).
 */
export type LoginResponse =
  | { user: User; twoFactorRequired?: undefined }
  | {
      twoFactorRequired: true;
      challengeToken: string;
      method: TwoFactorMethod;
      codeDelivery?: CodeDelivery;
    };

/** Début de l'activation d'une application d'authentification. */
export interface TotpEnrollment {
  /** Secret en base32, rendu une seule fois (saisie manuelle). */
  secret: string;
  /** URI `otpauth://` à afficher en QR code. */
  otpauthUri: string;
}

/**
 * Réponse de POST /auth/login-with-code : session ouverte, ou compte seulement
 * débloqué (second facteur actif : reconnexion par mot de passe puis code).
 */
export type LoginWithCodeResponse =
  | { user: User; passwordLoginRequired?: undefined }
  | { passwordLoginRequired: true };

export interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  isAuthenticated: boolean;
  /** La session n'a pas pu être vérifiée (panne passagère) : réessayer. */
  unavailable: boolean;
  logout: () => Promise<void>;
  refresh: () => Promise<UserProfile | null>;
}
