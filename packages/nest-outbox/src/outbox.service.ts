import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { OUTBOX_PRISMA_CLIENT, PrismaLikeClient } from './outbox.types';
import {
  OUTBOX_PAYLOAD_CODEC,
  OutboxPayloadCodec,
} from './outbox-payload.codec';

/**
 * Service d'enqueue d'événements outbox.
 *
 * Le contrat clé : `enqueue` accepte une transaction Prisma optionnelle pour
 * que l'écriture de l'event se fasse dans la **même transaction** que la
 * mutation métier. C'est la garantie zéro-perte du pattern : soit la mutation
 * ET l'event sont commités ensemble, soit rien n'est commit.
 *
 * Usage :
 * ```ts
 * await prisma.$transaction(async (tx) => {
 *   await tx.user.create({ data: {...} });
 *   await outboxService.enqueue('USER_EMAIL_VERIFICATION_CODE', { email, code }, tx);
 * });
 * ```
 */
@Injectable()
export class OutboxService {
  constructor(
    @Inject(OUTBOX_PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(OUTBOX_PAYLOAD_CODEC) private readonly codec: OutboxPayloadCodec,
  ) {}

  async enqueue(
    eventType: string,
    payload: unknown,
    tx?: PrismaLikeClient,
  ): Promise<{ id: string }> {
    const client = tx ?? this.prisma;
    const created = await client.outbox.create({
      data: {
        eventType,
        // Cast vers Prisma.JsonValue : `unknown` ne se sérialise pas implicitement.
        payload: this.codec.encode(payload) as object,
        status: 'PENDING',
      },
      select: { id: true },
    });
    return created;
  }

  /**
   * Supprime les events PENDING dont le `payload.userId` correspond. Utilisé
   * pour la cascade au delete user : si un user est supprimé avant qu'un mail
   * pour lui parte, on évite l'envoi vers un compte inexistant. Par convention,
   * tous les payloads d'events liés à un user incluent un champ `userId` (conservé
   * en clair dans l'enveloppe quand le payload est chiffré, cf. codec).
   *
   * Ne touche pas les events PROCESSING/DONE/FAILED — ces events ont déjà été
   * envoyés (ou en cours) et représentent l'historique technique.
   *
   * Retourne le nombre d'events supprimés.
   */
  async deletePendingByUserId(
    userId: string,
    tx?: PrismaLikeClient,
  ): Promise<number> {
    const client = tx ?? this.prisma;
    const result = await client.outbox.deleteMany({
      where: {
        status: 'PENDING',
        payload: { path: ['userId'], equals: userId },
      },
    });
    return result.count;
  }
}
