import type { PrismaClient, Prisma } from '@od-project/db-schema';

/**
 * Tokens d'injection NestJS exposés par le module.
 *
 * - `OUTBOX_PRISMA_CLIENT` : instance `PrismaClient` (typiquement `PrismaService`
 *   du consumer). Le module accepte n'importe quelle classe qui étend
 *   `PrismaClient` via l'option `prismaProvider` du `forRoot()`.
 * - `OUTBOX_HANDLERS` : tableau d'instances `OutboxHandler` agrégées par le
 *   module. Le `OutboxProcessor` les indexe par `type` au boot.
 */
export const OUTBOX_PRISMA_CLIENT = 'OUTBOX_PRISMA_CLIENT';
export const OUTBOX_HANDLERS = 'OUTBOX_HANDLERS';

export type OutboxStatus = 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED';

/**
 * Forme runtime d'un événement outbox tel que renvoyé par les méthodes du
 * service / processor. Dérivé du modèle Prisma mais avec `payload` typé
 * paramétriquement pour les handlers.
 */
export interface OutboxEvent<TPayload = unknown> {
  id: string;
  eventType: string;
  payload: TPayload;
  status: OutboxStatus;
  attempts: number;
  lastError: string | null;
  lockedAt: Date | null;
  scheduledAt: Date;
  processedAt: Date | null;
  createdAt: Date;
}

/**
 * Contrat d'un handler outbox. Un handler par `type` d'événement.
 *
 * Le `type` doit matcher la valeur stockée dans `outbox.event_type`
 * (ex: `'USER_EMAIL_VERIFICATION_CODE'`). Le payload est ce que le code métier
 * a passé à `OutboxService.enqueue(type, payload)`.
 *
 * Idempotence : le handler PEUT être rejoué (crash entre side-effect réussi
 * et marquage DONE → l'event reste PENDING). Concevoir le handler comme
 * idempotent (clés d'idempotence Stripe, déduplication côté provider, etc.)
 * ou accepter le risque de double envoi (souvent acceptable pour un mail
 * de vérification — l'utilisateur reçoit 2 mails identiques au pire).
 *
 * Échec définitif : une erreur qui porte `permanent: true` (cf.
 * `isPermanentFailure`) fait passer l'événement en FAILED tout de suite, sans
 * nouvelle tentative (requête refusée par le provider : la rejouer ne change
 * rien). Toute autre erreur est rejouée avec backoff.
 */
export interface OutboxHandler<TPayload = unknown> {
  readonly type: string;
  handle(payload: TPayload): Promise<void>;
}

/**
 * Vrai si l'erreur signale un échec définitif (`permanent: true`). Contrat
 * structurel : un adapter (mailer, paiement…) n'a pas besoin de dépendre de ce
 * package pour le respecter.
 */
export function isPermanentFailure(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { permanent?: unknown }).permanent === true
  );
}

/**
 * Vrai si le payload porte une échéance (`expiresAt`, date ISO) dépassée : un
 * code ou un lien périmé ne doit plus partir, même après une panne du
 * provider. Facultatif : un payload sans `expiresAt` n'expire jamais.
 */
export function isExpired(payload: unknown, now = Date.now()): boolean {
  const { expiresAt } = (payload ?? {}) as { expiresAt?: unknown };
  return typeof expiresAt === 'string' && Date.parse(expiresAt) <= now;
}

/**
 * Le `tx` accepté par `OutboxService.enqueue(...)` pour atomicité avec la
 * mutation métier : `prisma.$transaction(async (tx) => { ... ; outbox.enqueue(t, p, tx) })`.
 */
export type PrismaTransactionClient = Prisma.TransactionClient;

export type PrismaLikeClient = PrismaClient | Prisma.TransactionClient;
