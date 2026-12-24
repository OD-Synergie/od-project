import type { PrismaClient, Prisma } from '@od-project/db-schema';

/**
 * Token DI exposé par `LoginRecoveryModule.forRoot({ prismaProvider })` —
 * pointe sur le PrismaService du consumer (typiquement `useExisting: PrismaService`)
 * pour partager la même connexion.
 */
export const LOGIN_RECOVERY_PRISMA_CLIENT = 'LOGIN_RECOVERY_PRISMA_CLIENT';

export type PrismaLikeClient = PrismaClient | Prisma.TransactionClient;

/**
 * Catalogue des types d'événements outbox émis par ce package.
 *
 * La valeur stockée dans `outbox.event_type` est la string
 * `USER_LOGIN_RECOVERY_CODE` ; le `UserLoginRecoveryCodeHandler` matche sur
 * cette même string.
 */
export const OutboxEventType = {
  USER_LOGIN_RECOVERY_CODE: 'USER_LOGIN_RECOVERY_CODE',
} as const;

export type OutboxEventType =
  (typeof OutboxEventType)[keyof typeof OutboxEventType];

/**
 * Payload du `USER_LOGIN_RECOVERY_CODE`.
 *
 * L'`otp` est en **clair** (le hash est stocké en DB dans
 * `LoginRecoveryCode.codeHash`). Ce plaintext n'existe que :
 * - dans l'outbox row (jusqu'au cleanup à 30j post-DONE)
 * - dans le mail envoyé
 *
 * Le `userId` permet la purge des events PENDING quand on supprime un user
 * (cf. `OutboxService.deletePendingByUserId`).
 */
export interface UserLoginRecoveryCodePayload {
  userId: string;
  email: string;
  firstName: string;
  otp: string;
  /** Échéance (ISO) : passé ce délai, l'outbox n'envoie plus le mail. */
  expiresAt: string;
}
