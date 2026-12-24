import type { PrismaClient, Prisma } from '@od-project/db-schema';

/**
 * Token DI exposé par `PasswordResetModule.forRoot({ prismaProvider })` —
 * pointe sur le PrismaService du consumer (typiquement `useExisting: PrismaService`)
 * pour partager la même connexion.
 */
export const PASSWORD_RESET_PRISMA_CLIENT = 'PASSWORD_RESET_PRISMA_CLIENT';

export type PrismaLikeClient = PrismaClient | Prisma.TransactionClient;

/**
 * Catalogue des types d'événements outbox émis par ce package.
 *
 * La valeur stockée dans `outbox.event_type` est la string `USER_PASSWORD_RESET` ;
 * le `UserPasswordResetHandler` matche sur cette même string.
 */
export const OutboxEventType = {
  USER_PASSWORD_RESET: 'USER_PASSWORD_RESET',
  USER_PASSWORD_RESET_CODE: 'USER_PASSWORD_RESET_CODE',
  USER_ADMIN_INVITATION: 'USER_ADMIN_INVITATION',
} as const;

export type OutboxEventType =
  (typeof OutboxEventType)[keyof typeof OutboxEventType];

/**
 * Payload du `USER_PASSWORD_RESET`.
 *
 * Le `token` est en **clair** (le hash est stocké en DB dans
 * `PasswordResetToken`). Ce plaintext n'existe que :
 * - dans l'outbox row (jusqu'au cleanup à 30j post-DONE)
 * - dans le mail envoyé
 *
 * Le `userId` permet la purge des events PENDING quand on supprime un user
 * (cf. `OutboxService.deletePendingByUserId`).
 */
export interface UserPasswordResetPayload {
  userId: string;
  email: string;
  firstName: string;
  token: string;
  /** Échéance (ISO) : passé ce délai, l'outbox n'envoie plus le mail. */
  expiresAt: string;
  /**
   * `code-quota` : lien envoyé à la place d'un code (quota journalier de codes
   * atteint, de récupération de connexion ou de réinitialisation) ; le mail
   * l'explique.
   */
  reason?: 'code-quota';
}

/**
 * Issue d'une demande de lien : `link` (un lien vient de partir) ou `none`
 * (un lien encore valide est déjà en circulation : il n'est ni annulé ni
 * remplacé, sinon qui redemande sans cesse annulerait celui du titulaire).
 */
export type LinkDelivery = 'link' | 'none';

/** Issue d'une demande de code : `code`, ou un lien au quota (`LinkDelivery`). */
export type ResetCodeDelivery = 'code' | LinkDelivery;

/**
 * Payload du `USER_PASSWORD_RESET_CODE` (mail contenant un code à saisir dans
 * l'application). Le `code` est en clair ici, seul son hash est en DB.
 */
export interface UserPasswordResetCodePayload {
  userId: string;
  email: string;
  firstName: string;
  code: string;
  /** Échéance (ISO) : passé ce délai, l'outbox n'envoie plus le mail. */
  expiresAt: string;
}

/**
 * Payload du `USER_ADMIN_INVITATION` : mail d'activation d'un compte admin créé
 * depuis le panel. Le `code` est en clair ici, seul son hash est en DB.
 */
export interface UserAdminInvitationPayload {
  userId: string;
  email: string;
  firstName: string;
  code: string;
  /** Échéance (ISO) : passé ce délai, l'outbox n'envoie plus le mail. */
  expiresAt: string;
}
