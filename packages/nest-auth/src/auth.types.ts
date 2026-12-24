import type { UserProfile, UserPublic } from '@od-project/nest-users';
import type {
  CodeDelivery,
  TwoFactorMethod,
  TwoFactorVerification,
} from '@od-project/nest-two-factor';

export const AUTH_PRISMA_CLIENT = 'AUTH_PRISMA_CLIENT';

/** IP et appareil de la requête, pour le journal d'audit. */
export interface AuditContext {
  ip?: string;
  deviceId?: string;
}

/** Session ouverte : jetons d'accès et de rafraîchissement. */
export interface SessionResult {
  kind: 'session';
  user: UserPublic;
  token: string;
  refreshToken: string;
}

/**
 * Mot de passe correct, mais le second facteur est exigé : un code est parti
 * par mail (méthode EMAIL) ou est à lire dans l'application d'authentification
 * (TOTP) ; la session s'ouvrira avec `verifyTwoFactor`.
 */
export interface TwoFactorChallengeResult {
  kind: 'two-factor';
  challengeToken: string;
  method: TwoFactorMethod;
  /** Méthode EMAIL : code envoyé, déjà envoyé et encore valable, ou plafond atteint. */
  codeDelivery?: CodeDelivery;
}

/** Second facteur réussi : session, jeton d'appareil de confiance et ce qui a été accepté. */
export type VerifiedSessionResult = SessionResult & {
  trustToken: string;
  trustTokenTtlMs: number;
  via: Extract<TwoFactorVerification, { status: 'valid' }>['via'];
};

export type LoginResult = SessionResult | TwoFactorChallengeResult;

/** État du second facteur exposé par `/me`. */
export interface TwoFactorStatus {
  /** Second facteur effectivement exigé à la connexion. */
  twoFactorEnabled: boolean;
  /** Vrai pour un administrateur : l'utilisateur ne peut pas le désactiver. */
  twoFactorMandatory: boolean;
  /** Méthode appliquée à la connexion. */
  twoFactorMethod: TwoFactorMethod;
  /** Administrateur qui doit encore activer son application (sur le site web). */
  totpEnrollmentRequired: boolean;
  /** Super administrateur (statut géré par commande serveur). */
  isSuperAdmin: boolean;
}

export type AuthenticatedProfile = UserProfile & TwoFactorStatus;

/** Compte destinataire d'un mail du parcours d'authentification. */
export interface MailRecipient {
  userId: string;
  email: string;
  firstName: string;
}

/** Résultat d'une réinitialisation de mot de passe. */
export interface PasswordResetResult {
  userId: string;
  /** Vrai si elle vient d'activer un compte administrateur invité. */
  activatedAdmin: boolean;
}
