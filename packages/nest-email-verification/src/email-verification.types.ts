import type { PrismaClient, Prisma } from '@od-project/db-schema';

/**
 * Token DI exposé par `EmailVerificationModule.forRoot({ prismaProvider })` —
 * pointe sur le PrismaService du consumer (typiquement `useExisting: PrismaService`)
 * pour partager la même connexion.
 */
export const EMAIL_VERIFICATION_PRISMA_CLIENT =
  'EMAIL_VERIFICATION_PRISMA_CLIENT';

export type PrismaLikeClient = PrismaClient | Prisma.TransactionClient;

/**
 * Catalogue des types d'événements outbox émis par ce package.
 *
 * La valeur stockée dans `outbox.event_type` est la string `USER_EMAIL_VERIFICATION_CODE` ;
 * le `UserEmailVerificationCodeHandler` matche sur cette même string.
 */
export const OutboxEventType = {
  USER_EMAIL_VERIFICATION_CODE: 'USER_EMAIL_VERIFICATION_CODE',
} as const;

export type OutboxEventType =
  (typeof OutboxEventType)[keyof typeof OutboxEventType];

/**
 * Payload du `USER_EMAIL_VERIFICATION_CODE` (le mail contient un code à saisir, pas un lien). Le `code` est en clair ici
 * (le hash seul est en DB) ; `userId` permet la purge à la suppression du compte.
 */
export interface UserEmailVerificationCodePayload {
  userId: string;
  email: string;
  firstName: string;
  code: string;
  /** Échéance (ISO) : passé ce délai, l'outbox n'envoie plus le mail. */
  expiresAt: string;
}
