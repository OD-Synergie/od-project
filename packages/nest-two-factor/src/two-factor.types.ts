import type { PrismaClient, Prisma } from '@od-project/db-schema';
import type { EncryptionOptions } from '@od-project/encryption';

/**
 * Token DI exposé par `TwoFactorModule.forRoot({ prismaProvider })` — pointe
 * sur le PrismaService du consumer (`useExisting`) pour partager la même
 * connexion.
 */
export const TWO_FACTOR_PRISMA_CLIENT = 'TWO_FACTOR_PRISMA_CLIENT';

/** Options transmises par l'app (`TwoFactorModule.forRoot`). */
export const TWO_FACTOR_OPTIONS = 'TWO_FACTOR_OPTIONS';

export type PrismaLikeClient = PrismaClient | Prisma.TransactionClient;

/** Durée par défaut de la dispense accordée à l'appareil d'un utilisateur. */
export const DEFAULT_TRUST_HOURS = 18;

/** Durée par défaut de la dispense accordée à l'appareil d'un administrateur. */
export const DEFAULT_ADMIN_TRUST_HOURS = 9;

/** Nom affiché dans l'application d'authentification, à côté du compte. */
export const DEFAULT_TOTP_ISSUER = 'OD Project';

export interface TwoFactorOptions {
  /** Durée de validité d'un appareil de confiance d'un utilisateur, en heures. */
  trustHours: number;
  /** Durée de validité d'un appareil de confiance d'un administrateur, en heures. */
  adminTrustHours: number;
  /** Émetteur affiché par l'application d'authentification. */
  totpIssuer: string;
  /** Chiffrement du secret TOTP (`encryptionOptionsFromEnv()`). */
  encryption: EncryptionOptions;
}

/**
 * Méthodes du second facteur, alignées sur l'enum Prisma `TwoFactorMethod` :
 * code par mail, ou application d'authentification (obligatoire pour les
 * administrateurs après leur première connexion).
 */
export const TwoFactorMethod = {
  EMAIL: 'EMAIL',
  TOTP: 'TOTP',
} as const;

export type TwoFactorMethod =
  (typeof TwoFactorMethod)[keyof typeof TwoFactorMethod];

/** Ce qu'il faut savoir d'un compte pour décider du second facteur. */
export interface TwoFactorSubject {
  /** Rôle du compte (`ADMIN` ou `USER`). */
  role: string;
  twoFactorEnabled: boolean;
  twoFactorMethod: TwoFactorMethod;
}

/**
 * Résultat de la vérification d'un code à la connexion. `locked` : trop
 * d'échecs consécutifs sur le TOTP, l'app fait passer le compte en
 * récupération de connexion. `via` dit ce qui a été accepté.
 */
export type TwoFactorVerification =
  | { status: 'valid'; via: 'email' | 'totp' }
  | { status: 'invalid' }
  | { status: 'locked' };

/**
 * Sort du code par mail au login : envoyé, déjà envoyé et encore valable (rien
 * de nouveau ne part), ou plafond quotidien atteint (rien ne part).
 */
export type CodeDelivery = 'sent' | 'already-sent' | 'quota-reached';

/** Destinataire d'un code (l'email est déchiffré par l'app). */
export interface TwoFactorRecipient {
  userId: string;
  email: string;
  firstName: string;
}

/**
 * Type d'événement outbox émis par ce package : la valeur stockée dans
 * `outbox.event_type`, sur laquelle matche `UserTwoFactorCodeHandler`.
 */
export const OutboxEventType = {
  USER_TWO_FACTOR_CODE: 'USER_TWO_FACTOR_CODE',
} as const;

export type OutboxEventType =
  (typeof OutboxEventType)[keyof typeof OutboxEventType];

/**
 * Payload de `USER_TWO_FACTOR_CODE`. L'`otp` est en clair (seul son hash est
 * en base, dans `TwoFactorCode.codeHash`) : il n'existe que dans la ligne
 * d'outbox (chiffrée en production, purgée à 30 jours) et dans le mail.
 * `userId` permet la purge des événements en attente à la suppression du
 * compte.
 */
export interface UserTwoFactorCodePayload {
  userId: string;
  email: string;
  firstName: string;
  otp: string;
  /** Échéance (ISO) : passé ce délai, l'outbox n'envoie plus le mail. */
  expiresAt: string;
}
