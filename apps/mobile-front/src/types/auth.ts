export enum UserRole {
    USER = 'USER',
    ADMIN = 'ADMIN',
}

export enum Gender {
    MALE = 'MALE',
    FEMALE = 'FEMALE',
}

/**
 * Méthode du second facteur : code par mail, ou application d'authentification
 * (TOTP, administrateurs seulement ; activée depuis le site web).
 */
export type TwoFactorMethod = 'EMAIL' | 'TOTP';

/**
 * Méthode EMAIL : code envoyé, déjà envoyé et encore valable (rien de nouveau
 * n'est parti), ou plafond quotidien atteint (rien n'est parti).
 */
export type CodeDelivery = 'sent' | 'already-sent' | 'quota-reached';

export interface User {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
}

export interface UserInfos {
    userId: string;
    gender: Gender;
    birthdate: string; // AAAA-MM-JJ
    rgpdConsent: boolean;
}

export interface UserProfile {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: UserRole;
    userInfos?: UserInfos;
    /** Second facteur exigé à la connexion (toujours vrai pour un ADMIN). */
    twoFactorEnabled?: boolean;
    /** Vrai pour un ADMIN : le second facteur ne peut pas être désactivé. */
    twoFactorMandatory?: boolean;
    /** Méthode appliquée à la connexion. */
    twoFactorMethod?: TwoFactorMethod;
    /** Administrateur qui doit activer son application (sur le site web). */
    totpEnrollmentRequired?: boolean;
    /** Super administrateur (gestion des admins depuis le site web). */
    isSuperAdmin?: boolean;
}

/** Jetons d'une session ouverte, rendus dans le corps par le mobile-back. */
export interface SessionResponse {
    user: UserProfile;
    accessToken: string;
    refreshToken: string;
}

/**
 * Réponse de POST /auth/login : session ouverte, ou second facteur exigé, à
 * saisir avec `challengeToken` : code parti par mail (`EMAIL`) ou affiché par
 * l'application d'authentification (`TOTP`).
 */
export type LoginResponse =
    | (SessionResponse & { twoFactorRequired?: undefined })
    | {
          twoFactorRequired: true;
          challengeToken: string;
          method: TwoFactorMethod;
          codeDelivery?: CodeDelivery;
      };

/** Réponse de POST /auth/login/verify-2fa : session + jeton de confiance. */
export interface VerifyTwoFactorResponse extends SessionResponse {
    trustToken: string;
}

/**
 * Réponse de POST /auth/login-with-code : session ouverte, ou compte seulement
 * débloqué (second facteur actif : reconnexion par mot de passe puis code).
 */
export type LoginWithCodeResponse =
    | (SessionResponse & { passwordLoginRequired?: undefined })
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

export interface UserInfosResponse {
    user: UserProfile;
}
