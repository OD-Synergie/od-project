import 'reflect-metadata';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxProcessor } from './outbox.processor';
import { OutboxHandler } from './outbox.types';
import type { OutboxPayloadCodec } from './outbox-payload.codec';

const MAX_ATTEMPTS = 5;

const identityCodec: OutboxPayloadCodec = {
  encode: (p) => p,
  decode: (p) => p,
};

// Construit une ligne brute (snake_case) telle que la renvoie le $queryRaw du
// claim. `attempts` est la valeur déjà incrémentée par le UPDATE.
function rawRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'evt-1',
    event_type: 'TYPE_A',
    payload: { userId: 'u1' },
    status: 'PROCESSING',
    attempts: 1,
    last_error: null,
    locked_at: new Date(),
    scheduled_at: new Date(),
    processed_at: null,
    created_at: new Date(),
    ...overrides,
  };
}

function makePrismaMock() {
  return {
    $queryRaw: vi.fn().mockResolvedValue([]),
    outbox: {
      update: vi.fn().mockResolvedValue(undefined),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

function makeHandler(type: string): OutboxHandler & {
  handle: ReturnType<typeof vi.fn>;
} {
  return { type, handle: vi.fn().mockResolvedValue(undefined) };
}

function pollingFlag(processor: OutboxProcessor): boolean {
  return (processor as unknown as { polling: boolean }).polling;
}

describe('OutboxProcessor', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let codec: OutboxPayloadCodec;

  beforeEach(() => {
    codec = identityCodec;
    prisma = makePrismaMock();
    // Silence les logs Nest pendant les tests.
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeProcessor(handlers: OutboxHandler[] = []) {
    return new OutboxProcessor(
      prisma as unknown as PrismaClient,
      handlers,
      codec,
    );
  }

  describe('constructor', () => {
    it('registers handlers indexed by type', () => {
      const handler = makeHandler('TYPE_A');
      const processor = makeProcessor([handler]);
      const map = (
        processor as unknown as { handlerByType: Map<string, unknown> }
      ).handlerByType;
      expect(map.get('TYPE_A')).toBe(handler);
    });

    it('throws on a duplicate handler type', () => {
      expect(() =>
        makeProcessor([makeHandler('TYPE_A'), makeHandler('TYPE_A')]),
      ).toThrow(/duplicate handler for type "TYPE_A"/);
    });
  });

  describe('pollPending', () => {
    it('does nothing when no event is claimed', async () => {
      prisma.$queryRaw.mockResolvedValue([]);
      const processor = makeProcessor([makeHandler('TYPE_A')]);

      await processor.pollPending();

      expect(prisma.outbox.update).not.toHaveBeenCalled();
    });

    it('dispatches a claimed event to its handler and marks it DONE', async () => {
      prisma.$queryRaw.mockResolvedValue([
        rawRow({ event_type: 'TYPE_A', payload: { userId: 'u1' } }),
      ]);
      const handler = makeHandler('TYPE_A');
      const processor = makeProcessor([handler]);

      await processor.pollPending();

      expect(handler.handle).toHaveBeenCalledWith({ userId: 'u1' });
      const arg = prisma.outbox.update.mock.calls[0]![0];
      expect(arg.where).toEqual({ id: 'evt-1' });
      expect(arg.data.status).toBe('DONE');
      expect(arg.data.processedAt).toBeInstanceOf(Date);
      expect(arg.data.lastError).toBeNull();
      expect(arg.data).not.toHaveProperty('payload');
    });

    it('keeps an encrypted payload when marking DONE', async () => {
      codec = { encode: (p) => p, decode: (p) => p };
      prisma.$queryRaw.mockResolvedValue([
        rawRow({ event_type: 'TYPE_A', payload: { userId: 'u1', __enc: 'x' } }),
      ]);

      await makeProcessor([makeHandler('TYPE_A')]).pollPending();

      const arg = prisma.outbox.update.mock.calls[0]![0];
      expect(arg.data.status).toBe('DONE');
      expect(arg.data).not.toHaveProperty('payload');
    });

    it('decodes the stored payload before handing it to the handler', async () => {
      codec = { encode: (p) => p, decode: () => ({ email: 'a@b.c' }) };
      prisma.$queryRaw.mockResolvedValue([
        rawRow({ event_type: 'TYPE_A', payload: { __enc: 'x' } }),
      ]);
      const handler = makeHandler('TYPE_A');

      await makeProcessor([handler]).pollPending();

      expect(handler.handle).toHaveBeenCalledWith({ email: 'a@b.c' });
    });

    it.each([
      // Dates fixes : elles figurent dans le nom du test, que Stryker utilise
      // pour le retrouver d'une exécution à l'autre.
      ['a past expiry', '2020-01-01T00:00:00.000Z', false],
      ['a future expiry', '2999-01-01T00:00:00.000Z', true],
      ['an expiry that is not a date string', 0, true],
    ])('%s: event sent? (%s -> %s)', async (_label, expiresAt, sent) => {
      const handler = makeHandler('TYPE_A');
      prisma.$queryRaw.mockResolvedValue([
        rawRow({ payload: { userId: 'u1', expiresAt } }),
      ]);
      await makeProcessor([handler]).pollPending();

      expect(handler.handle).toHaveBeenCalledTimes(sent ? 1 : 0);
      const { where, data } = prisma.outbox.update.mock.calls[0]![0] as {
        where: { id: string };
        data: { status: string; lastError: string | null };
      };
      expect(where).toEqual({ id: 'evt-1' });
      expect(data.status).toBe(sent ? 'DONE' : 'FAILED');
      expect(data.lastError).toBe(sent ? null : 'Expired before delivery');
    });

    it('skips work when a poll is already in flight (overlap guard)', async () => {
      const processor = makeProcessor([makeHandler('TYPE_A')]);
      (processor as unknown as { polling: boolean }).polling = true;

      await processor.pollPending();

      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('resets the overlap guard even when the claim throws', async () => {
      prisma.$queryRaw.mockRejectedValueOnce(new Error('db down'));
      const processor = makeProcessor([makeHandler('TYPE_A')]);

      await processor.pollPending();

      expect(Logger.prototype.error).toHaveBeenCalled();
      expect(pollingFlag(processor)).toBe(false);
    });

    it('keeps the overlap guard armed while an event is being processed', async () => {
      prisma.$queryRaw.mockResolvedValue([rawRow()]);
      const handler = makeHandler('TYPE_A');
      const processor = makeProcessor([handler]);
      let pollingDuringHandle: boolean | undefined;
      handler.handle.mockImplementation(async () => {
        pollingDuringHandle = pollingFlag(processor);
      });

      await processor.pollPending();

      expect(pollingDuringHandle).toBe(true);
    });

    it('survives a non-Error rejection from the claim', async () => {
      prisma.$queryRaw.mockRejectedValueOnce('db exploded');
      const processor = makeProcessor([makeHandler('TYPE_A')]);

      await processor.pollPending();

      expect(Logger.prototype.error).toHaveBeenCalledWith(
        'pollPending crashed',
        'db exploded',
      );
      expect(pollingFlag(processor)).toBe(false);
    });
  });

  describe('processEvent (via pollPending)', () => {
    it('marks an event FAILED when no handler is registered for its type', async () => {
      prisma.$queryRaw.mockResolvedValue([rawRow({ event_type: 'UNKNOWN' })]);
      const processor = makeProcessor([makeHandler('TYPE_A')]);

      await processor.pollPending();

      const arg = prisma.outbox.update.mock.calls[0]![0];
      expect(arg.where).toEqual({ id: 'evt-1' });
      expect(arg.data.status).toBe('FAILED');
      expect(arg.data.lastError).toContain('No handler registered');
    });

    describe('when the handler throws', () => {
      beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
      });
      afterEach(() => vi.useRealTimers());

      it('reschedules to PENDING with exponential backoff below max attempts', async () => {
        prisma.$queryRaw.mockResolvedValue([rawRow({ attempts: 1 })]);
        const handler = makeHandler('TYPE_A');
        handler.handle.mockRejectedValue(new Error('boom'));
        const processor = makeProcessor([handler]);

        await processor.pollPending();

        const arg = prisma.outbox.update.mock.calls[0]![0];
        expect(arg.where).toEqual({ id: 'evt-1' });
        expect(arg.data.status).toBe('PENDING');
        expect(arg.data.lastError).toBe('boom');
        // Backoff = 5^attempts * 1000 = 5000ms pour attempts=1.
        expect(arg.data.scheduledAt).toEqual(new Date(Date.now() + 5000));
        // Retry transitoire → pas d'alerte error (réservée à l'échec permanent).
        expect(Logger.prototype.error).not.toHaveBeenCalled();
      });

      it('marks FAILED without rescheduling once max attempts are reached', async () => {
        prisma.$queryRaw.mockResolvedValue([
          rawRow({ attempts: MAX_ATTEMPTS }),
        ]);
        const handler = makeHandler('TYPE_A');
        handler.handle.mockRejectedValue(new Error('boom'));
        const processor = makeProcessor([handler]);

        await processor.pollPending();

        const arg = prisma.outbox.update.mock.calls[0]![0];
        expect(arg.data.status).toBe('FAILED');
        expect(arg.data.lastError).toBe('boom');
        expect(arg.data.scheduledAt).toBeUndefined();
        // Échec permanent → alerte ops (on vérifie l'appel, pas le texte).
        expect(Logger.prototype.error).toHaveBeenCalled();
      });

      it('marks FAILED at once on a permanent failure, without retrying', async () => {
        prisma.$queryRaw.mockResolvedValue([rawRow({ attempts: 1 })]);
        const handler = makeHandler('TYPE_A');
        handler.handle.mockRejectedValue(
          Object.assign(new Error('rejected by provider'), { permanent: true }),
        );
        const processor = makeProcessor([handler]);

        await processor.pollPending();

        const arg = prisma.outbox.update.mock.calls[0]![0];
        expect(arg.data.status).toBe('FAILED');
        expect(arg.data.lastError).toBe('rejected by provider');
        expect(arg.data.scheduledAt).toBeUndefined();
        expect(Logger.prototype.error).toHaveBeenCalled();
      });

      it('retries an error whose permanent flag is not exactly true', async () => {
        prisma.$queryRaw.mockResolvedValue([rawRow({ attempts: 1 })]);
        const handler = makeHandler('TYPE_A');
        handler.handle.mockRejectedValue(
          Object.assign(new Error('maybe'), { permanent: 'yes' }),
        );
        const processor = makeProcessor([handler]);

        await processor.pollPending();

        expect(prisma.outbox.update.mock.calls[0]![0].data.status).toBe(
          'PENDING',
        );
      });

      it('stringifies a non-Error rejection', async () => {
        prisma.$queryRaw.mockResolvedValue([rawRow({ attempts: 1 })]);
        const handler = makeHandler('TYPE_A');
        handler.handle.mockRejectedValue('plain string');
        const processor = makeProcessor([handler]);

        await processor.pollPending();

        expect(prisma.outbox.update.mock.calls[0]![0].data.lastError).toBe(
          'plain string',
        );
      });
    });
  });

  describe('resetStaleLocks', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    });
    afterEach(() => vi.useRealTimers());

    it('resets PROCESSING events locked beyond the timeout back to PENDING', async () => {
      prisma.outbox.updateMany.mockResolvedValue({ count: 2 });
      const processor = makeProcessor();

      await processor.resetStaleLocks();

      const arg = prisma.outbox.updateMany.mock.calls[0]![0];
      expect(arg.where.status).toBe('PROCESSING');
      expect(arg.where.lockedAt.lt).toEqual(
        new Date(Date.now() - 5 * 60 * 1000),
      );
      expect(arg.data).toEqual({ status: 'PENDING' });
    });

    it('does not log when no stale lock is found', async () => {
      prisma.outbox.updateMany.mockResolvedValue({ count: 0 });
      const processor = makeProcessor();

      await processor.resetStaleLocks();

      expect(Logger.prototype.warn).not.toHaveBeenCalled();
    });

    it('warns when stale locks were reset', async () => {
      prisma.outbox.updateMany.mockResolvedValue({ count: 2 });
      const processor = makeProcessor();

      await processor.resetStaleLocks();

      expect(Logger.prototype.warn).toHaveBeenCalled();
    });
  });

  describe('cleanupOldDone', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    });
    afterEach(() => vi.useRealTimers());

    it('deletes DONE and FAILED events older than the retention window', async () => {
      prisma.outbox.deleteMany.mockResolvedValue({ count: 7 });
      const processor = makeProcessor();

      await processor.cleanupOldDone();

      const arg = prisma.outbox.deleteMany.mock.calls[0]![0];
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      expect(arg.where.OR).toEqual([
        { status: 'DONE', processedAt: { lt: cutoff } },
        { status: 'FAILED', createdAt: { lt: cutoff } },
      ]);
    });
  });
});
