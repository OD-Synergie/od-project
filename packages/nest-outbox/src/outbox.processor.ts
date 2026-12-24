import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';
import type { PrismaClient } from '@od-project/db-schema';
import { Prisma } from '@od-project/db-schema';
import {
  OUTBOX_PAYLOAD_CODEC,
  OutboxPayloadCodec,
} from './outbox-payload.codec';
import {
  OUTBOX_HANDLERS,
  OUTBOX_PRISMA_CLIENT,
  OutboxEvent,
  OutboxHandler,
  OutboxStatus,
  isExpired,
  isPermanentFailure,
} from './outbox.types';

/**
 * Worker outbox.
 *
 * Trois cron jobs :
 * 1. `pollPending` (`@Interval(5000)`) — claim atomique d'un batch d'events
 *    PENDING via `UPDATE … FOR UPDATE SKIP LOCKED`, dispatch vers les handlers,
 *    marquage DONE / FAILED.
 * 2. `resetStaleLocks` (`@Interval(60000)`) — reset à PENDING les events bloqués
 *    en PROCESSING depuis > 5min (un worker a probablement crashé pendant
 *    le traitement → on rejoue).
 * 3. `cleanupOldDone` (`@Cron('0 3 * * *')`) — purge des events DONE et FAILED
 *    de plus de 30 jours (rétention pour debug). Le payload est conservé jusqu'à
 *    cette purge, DONE comme FAILED (chiffré si le chiffrement est actif,
 *    lisible en dev pour les E2E).
 */
@Injectable()
export class OutboxProcessor {
  private readonly logger = new Logger(OutboxProcessor.name);
  private readonly handlerByType = new Map<string, OutboxHandler>();

  /** Taille max d'un batch claim. Au-delà → laisser le tick suivant prendre le relais. */
  private readonly BATCH_SIZE = 10;
  /** Tentatives max avant de marquer FAILED. */
  private readonly MAX_ATTEMPTS = 5;
  /** Visibility timeout : event en PROCESSING depuis plus longtemps → considéré orphelin. */
  private readonly LOCK_TIMEOUT_MS = 5 * 60 * 1000;
  /** Rétention des events DONE avant purge. */
  private readonly DONE_RETENTION_DAYS = 30;
  /** Garde anti-overlap entre deux ticks Interval (un poll long ne fait pas s'empiler les suivants). */
  private polling = false;

  constructor(
    @Inject(OUTBOX_PRISMA_CLIENT) private readonly prisma: PrismaClient,
    @Inject(OUTBOX_HANDLERS) handlers: OutboxHandler[],
    @Inject(OUTBOX_PAYLOAD_CODEC) private readonly codec: OutboxPayloadCodec,
  ) {
    for (const handler of handlers) {
      if (this.handlerByType.has(handler.type)) {
        throw new Error(
          `OutboxProcessor: duplicate handler for type "${handler.type}".`,
        );
      }
      this.handlerByType.set(handler.type, handler);
    }
    // Stryker disable next-line CallExpression: appel de log, non asserté (anti-bruit)
    this.logger.log(
      // Stryker disable next-line StringLiteral,ArrayDeclaration: message de log, non asserté (anti-bruit)
      `Registered ${handlers.length} handler(s): ${[...this.handlerByType.keys()].join(', ')}`,
    );
  }

  // ============================================
  // Poll loop
  // ============================================

  @Interval(5000)
  async pollPending(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      await this.pollOnce();
    } catch (e) {
      this.logger.error(
        'pollPending crashed',
        e instanceof Error ? e.stack : e,
      );
    } finally {
      this.polling = false;
    }
  }

  private async pollOnce(): Promise<void> {
    const claimed = await this.claimBatch();
    for (const event of claimed) {
      await this.processEvent(event);
    }
  }

  /**
   * Claim atomique : marque un lot de PENDING comme PROCESSING via
   * `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`.
   *
   * `SKIP LOCKED` est essentiel pour le multi-worker : si plusieurs replicas
   * polent en même temps, chacun obtient un sous-ensemble disjoint, jamais
   * deux workers ne traitent le même event.
   */
  private async claimBatch(): Promise<OutboxEvent[]> {
    // Stryker disable next-line StringLiteral: SQL brut, Prisma mocké en TU —
    // sa correctness syntaxique/sémantique n'est vérifiable que contre une
    // vraie DB (couvert par les E2E, même rationale que prisma.service.ts).
    const rows = await this.prisma.$queryRaw<RawOutboxRow[]>(Prisma.sql`
      UPDATE outbox
      SET status = 'PROCESSING',
          locked_at = NOW(),
          attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM outbox
        WHERE status = 'PENDING' AND scheduled_at <= NOW()
        ORDER BY created_at
        LIMIT ${this.BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, event_type, payload, status, attempts, last_error, locked_at, scheduled_at, processed_at, created_at
    `);
    return rows.map(rowToEvent);
  }

  private async processEvent(event: OutboxEvent): Promise<void> {
    const handler = this.handlerByType.get(event.eventType);
    if (!handler) {
      await this.markMissingHandler(event);
      return;
    }

    try {
      const payload = this.codec.decode(event.payload);
      if (isExpired(payload)) {
        await this.markExpired(event);
        return;
      }
      await handler.handle(payload);
      await this.markDone(event);
    } catch (e) {
      await this.handleProcessingFailure(event, e);
    }
  }

  private async markMissingHandler(event: OutboxEvent): Promise<void> {
    // Pas de handler pour ce type → marquer FAILED (anomalie de configuration).
    // Stryker disable next-line CallExpression: appel de log, non asserté (anti-bruit)
    this.logger.error(
      // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
      `No handler registered for event type "${event.eventType}" (id=${event.id})`,
    );
    await this.prisma.outbox.update({
      where: { id: event.id },
      data: {
        status: 'FAILED',
        lastError: `No handler registered for type "${event.eventType}"`,
      },
    });
  }

  /** Trop tard pour être utile (code ou lien périmé) : FAILED, sans envoi. */
  private async markExpired(event: OutboxEvent): Promise<void> {
    // Stryker disable next-line CallExpression: appel de log, non asserté (anti-bruit)
    this.logger.warn(
      // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
      `Event ${event.id} (${event.eventType}) expired before delivery: not sent.`,
    );
    await this.prisma.outbox.update({
      where: { id: event.id },
      data: { status: 'FAILED', lastError: 'Expired before delivery' },
    });
  }

  private async markDone(event: OutboxEvent): Promise<void> {
    await this.prisma.outbox.update({
      where: { id: event.id },
      data: {
        status: 'DONE',
        processedAt: new Date(),
        lastError: null,
        // Le payload est conservé jusqu'à la purge de rétention (30 j). En
        // production il est chiffré (ENABLE_DATA_ENCRYPTION=true est imposé par
        // validateEnv) ; en dev (chiffrement désactivé) il reste lisible, ce qui
        // permet aux E2E de relire le token émis sans dépendre du timing du worker.
      },
    });
  }

  private async handleProcessingFailure(
    event: OutboxEvent,
    e: unknown,
  ): Promise<void> {
    const errorMessage = e instanceof Error ? e.message : String(e);
    const { giveUp, nextStatus, scheduledAt } = this.computeRetryOutcome(
      event,
      isPermanentFailure(e),
    );

    // Stryker disable next-line CallExpression: appel de log, non asserté (anti-bruit)
    this.logger.warn(
      // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
      `Event ${event.id} (${event.eventType}) failed (attempt ${event.attempts}/${this.MAX_ATTEMPTS}): ${errorMessage}`,
    );

    await this.prisma.outbox.update({
      where: { id: event.id },
      data: {
        status: nextStatus,
        lastError: errorMessage,
        ...(scheduledAt && { scheduledAt }),
      },
    });

    if (giveUp) {
      this.logger.error(
        // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
        `Event ${event.id} (${event.eventType}) marked FAILED (permanent failure or max attempts ${this.MAX_ATTEMPTS} reached).`,
      );
    }
  }

  /**
   * Échec définitif (erreur `permanent`) ou tentatives épuisées : FAILED.
   * Sinon, nouvelle tentative avec backoff.
   */
  private computeRetryOutcome(
    event: OutboxEvent,
    permanent: boolean,
  ): {
    giveUp: boolean;
    nextStatus: OutboxStatus;
    scheduledAt: Date | undefined;
  } {
    const giveUp = permanent || event.attempts >= this.MAX_ATTEMPTS;
    if (giveUp) {
      return { giveUp, nextStatus: 'FAILED', scheduledAt: undefined };
    }
    // Backoff exponentiel : 5s, 25s, 2min05, 10min25, 52min05.
    const backoffMs = Math.pow(5, event.attempts) * 1000;
    return {
      giveUp,
      nextStatus: 'PENDING',
      scheduledAt: new Date(Date.now() + backoffMs),
    };
  }

  // ============================================
  // Visibility timeout reset
  // ============================================

  @Interval(60000)
  async resetStaleLocks(): Promise<void> {
    const cutoff = new Date(Date.now() - this.LOCK_TIMEOUT_MS);
    const result = await this.prisma.outbox.updateMany({
      where: { status: 'PROCESSING', lockedAt: { lt: cutoff } },
      data: { status: 'PENDING' },
    });
    if (result.count > 0) {
      this.logger.warn(
        // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
        `Reset ${result.count} stale PROCESSING event(s) to PENDING (lock > ${this.LOCK_TIMEOUT_MS}ms).`,
      );
    }
  }

  // ============================================
  // Cleanup quotidien
  // ============================================

  @Cron('0 3 * * *')
  async cleanupOldDone(): Promise<void> {
    const cutoff = new Date(
      Date.now() - this.DONE_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const result = await this.prisma.outbox.deleteMany({
      where: {
        OR: [
          { status: 'DONE', processedAt: { lt: cutoff } },
          { status: 'FAILED', createdAt: { lt: cutoff } },
        ],
      },
    });
    // Stryker disable next-line CallExpression: appel de log, non asserté (anti-bruit)
    this.logger.log(
      // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
      `Cleanup: deleted ${result.count} DONE/FAILED event(s) older than ${this.DONE_RETENTION_DAYS} days.`,
    );
  }
}

// ============================================
// Mapping snake_case (raw) → camelCase (typé)
// ============================================

interface RawOutboxRow {
  id: string;
  event_type: string;
  payload: unknown;
  status: string;
  attempts: number;
  last_error: string | null;
  locked_at: Date | null;
  scheduled_at: Date;
  processed_at: Date | null;
  created_at: Date;
}

function rowToEvent(row: RawOutboxRow): OutboxEvent {
  return {
    id: row.id,
    eventType: row.event_type,
    payload: row.payload,
    status: row.status as OutboxStatus,
    attempts: row.attempts,
    lastError: row.last_error,
    lockedAt: row.locked_at,
    scheduledAt: row.scheduled_at,
    processedAt: row.processed_at,
    createdAt: row.created_at,
  };
}
