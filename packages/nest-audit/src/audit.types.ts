import type { PrismaClient } from '@od-project/db-schema';
import type { EncryptionOptions } from '@od-project/encryption';

export const AUDIT_PRISMA_CLIENT = 'AUDIT_PRISMA_CLIENT';
export const AUDIT_OPTIONS = 'AUDIT_OPTIONS';

/** Durée de conservation par défaut d'une ligne du journal. */
export const DEFAULT_AUDIT_RETENTION_DAYS = 365;

/**
 * Actions journalisées. Liste fermée : ajouter une action ici, jamais de chaîne
 * libre dans les controllers (le journal doit rester interrogeable).
 */
export const AuditAction = {
  SIGNUP: 'SIGNUP',
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT',
  EMAIL_VERIFIED: 'EMAIL_VERIFIED',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET: 'PASSWORD_RESET',
  // Changement par l'utilisateur connecté (mot de passe actuel exigé).
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  LOGIN_RECOVERY_CODE_REQUESTED: 'LOGIN_RECOVERY_CODE_REQUESTED',
  LOGIN_RECOVERY_SUCCESS: 'LOGIN_RECOVERY_SUCCESS',
  REFRESH_TOKEN_REUSE: 'REFRESH_TOKEN_REUSE',
  ACCOUNT_DELETED: 'ACCOUNT_DELETED',
  ADMIN_CREATED: 'ADMIN_CREATED',
  ADMIN_ACTIVATED: 'ADMIN_ACTIVATED',
  ACCOUNT_UNBLOCKED: 'ACCOUNT_UNBLOCKED',
  // Seuil d'échecs atteint (mot de passe ou TOTP) : le compte passe en
  // récupération de connexion ; mauvais code de récupération saisi.
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
  LOGIN_RECOVERY_FAILED: 'LOGIN_RECOVERY_FAILED',
  // Code d'activation renvoyé à un admin invité, depuis le panel.
  ADMIN_INVITATION_RESENT: 'ADMIN_INVITATION_RESENT',
  RGPD_CONSENT_UPDATED: 'RGPD_CONSENT_UPDATED',
  // Mail "nouvelle connexion" envoyé (sert aussi de limiteur : 1 par heure et par compte).
  NEW_DEVICE_ALERT_SENT: 'NEW_DEVICE_ALERT_SENT',
  // Second facteur : réglage par l'utilisateur, et code refusé à la connexion.
  TWO_FACTOR_ENABLED: 'TWO_FACTOR_ENABLED',
  TWO_FACTOR_DISABLED: 'TWO_FACTOR_DISABLED',
  TWO_FACTOR_FAILED: 'TWO_FACTOR_FAILED',
  // Application d'authentification (TOTP, obligatoire pour les administrateurs) :
  // activation, remplacement (changement de téléphone), réinitialisation par un
  // super administrateur.
  TOTP_ENABLED: 'TOTP_ENABLED',
  TOTP_REPLACED: 'TOTP_REPLACED',
  TOTP_RESET_BY_ADMIN: 'TOTP_RESET_BY_ADMIN',
  // Super administrateurs : révocation d'un admin, statut donné ou retiré (par
  // commande serveur).
  ADMIN_REVOKED: 'ADMIN_REVOKED',
  SUPER_ADMIN_GRANTED: 'SUPER_ADMIN_GRANTED',
  SUPER_ADMIN_REVOKED: 'SUPER_ADMIN_REVOKED',
} as const;

export type AuditActionType = (typeof AuditAction)[keyof typeof AuditAction];

export type AuditSource = 'web' | 'mobile';

export interface AuditEntry {
  action: AuditActionType;
  /** Qui agit (absent si inconnu : login échoué, signup anti-énumération…). */
  actorUserId?: string;
  /** Sur qui l'action porte, si différent de l'acteur (suppression par un admin…). */
  targetUserId?: string;
  /** IP du client (`req.ip`, `trust proxy` configuré dans main.ts). */
  ip?: string;
  /**
   * Identifiant d'appareil (jeton aléatoire fourni par le client). Non fiable
   * (falsifiable) : sert à reconnaître un appareil habituel, pas à prouver une
   * identité. Seul son blind index est stocké.
   */
  deviceId?: string;
}

export interface AuditModuleOptions {
  /** Classe du PrismaService du consumer (injectée via `useExisting`). */
  prismaProvider: new (...args: never[]) => unknown;
  /** Quel back écrit les lignes. */
  source: AuditSource;
  /**
   * Options de chiffrement (`encryptionOptionsFromEnv()`). L'IP est chiffrée
   * selon `enabled` ; son blind index est, lui, toujours réel.
   */
  encryption: EncryptionOptions;
  /** Durée de conservation en jours (défaut : 365). */
  retentionDays?: number;
}

/** Délai minimal entre deux alertes "nouvel appareil" pour un même compte. */
export const NEW_DEVICE_ALERT_COOLDOWN_MS = 60 * 60 * 1000;

export const OutboxEventType = {
  USER_NEW_DEVICE_LOGIN: 'USER_NEW_DEVICE_LOGIN',
  USER_SECURITY_NOTICE: 'USER_SECURITY_NOTICE',
} as const;

/**
 * Changements de sécurité signalés au titulaire du compte par mail
 * (`SecurityNotifier`) : il doit pouvoir réagir s'il n'en est pas l'auteur.
 */
export const SecurityNoticeKind = {
  TOTP_ENABLED: 'TOTP_ENABLED',
  TOTP_REPLACED: 'TOTP_REPLACED',
  TOTP_RESET: 'TOTP_RESET',
  ACCOUNT_UNBLOCKED_BY_ADMIN: 'ACCOUNT_UNBLOCKED_BY_ADMIN',
  ADMIN_REVOKED: 'ADMIN_REVOKED',
  TWO_FACTOR_DISABLED: 'TWO_FACTOR_DISABLED',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
} as const;

export type SecurityNoticeKindType =
  (typeof SecurityNoticeKind)[keyof typeof SecurityNoticeKind];

/** Payload du mail d'alerte de sécurité (chiffré par l'outbox s'il le faut). */
export interface UserSecurityNoticePayload {
  userId: string;
  email: string;
  firstName: string;
  kind: SecurityNoticeKindType;
  occurredAt: string;
  source: AuditSource;
}

/**
 * Payload du mail "nouvelle connexion". `userId` permet la purge des events
 * PENDING à la suppression du compte ; l'IP est en clair ici (affichée dans le
 * mail) mais le payload est chiffré par l'outbox quand le chiffrement est actif.
 */
export interface UserNewDeviceLoginPayload {
  userId: string;
  email: string;
  firstName: string;
  ip?: string;
  occurredAt: string;
  source: AuditSource;
}

export interface TrackedUser {
  id: string;
  email: string;
  firstName: string;
}

export type AuditPrismaClient = Pick<PrismaClient, 'auditLog'>;
