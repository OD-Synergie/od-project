import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from './outbox.service';
import type { OutboxPayloadCodec } from './outbox-payload.codec';

function makePrismaMock() {
  return {
    outbox: {
      create: vi.fn().mockResolvedValue({ id: 'evt-1' }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe('OutboxService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: OutboxService;
  let codec: OutboxPayloadCodec;

  beforeEach(() => {
    prisma = makePrismaMock();
    codec = { encode: (p) => p, decode: (p) => p };
    service = new OutboxService(prisma as unknown as PrismaClient, codec);
  });

  describe('enqueue', () => {
    it('creates a PENDING event with the type and payload, returns its id', async () => {
      const result = await service.enqueue('USER_EMAIL_VERIFICATION', {
        userId: 'u1',
        token: 'tok',
      });

      expect(result).toEqual({ id: 'evt-1' });
      const arg = prisma.outbox.create.mock.calls[0]![0];
      expect(arg.data).toEqual({
        eventType: 'USER_EMAIL_VERIFICATION',
        payload: { userId: 'u1', token: 'tok' },
        status: 'PENDING',
      });
      expect(arg.select).toEqual({ id: true });
    });

    it('stores the codec-encoded payload', async () => {
      codec = {
        encode: () => ({ userId: 'u1', __enc: 'sealed' }),
        decode: (p) => p,
      };
      service = new OutboxService(prisma as unknown as PrismaClient, codec);

      await service.enqueue('T', { userId: 'u1', email: 'a@b.c' });

      expect(prisma.outbox.create.mock.calls[0]![0].data.payload).toEqual({
        userId: 'u1',
        __enc: 'sealed',
      });
    });

    it('uses the provided transaction client when given (atomicity)', async () => {
      const tx = makePrismaMock();
      await service.enqueue('T', { a: 1 }, tx as never);

      expect(tx.outbox.create).toHaveBeenCalledTimes(1);
      expect(prisma.outbox.create).not.toHaveBeenCalled();
    });
  });

  describe('deletePendingByUserId', () => {
    it('deletes only PENDING events matching payload.userId and returns the count', async () => {
      prisma.outbox.deleteMany.mockResolvedValue({ count: 3 });

      const count = await service.deletePendingByUserId('u1');

      expect(count).toBe(3);
      const arg = prisma.outbox.deleteMany.mock.calls[0]![0];
      expect(arg.where).toEqual({
        status: 'PENDING',
        payload: { path: ['userId'], equals: 'u1' },
      });
    });

    it('uses the provided transaction client when given', async () => {
      const tx = makePrismaMock();
      await service.deletePendingByUserId('u1', tx as never);

      expect(tx.outbox.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.outbox.deleteMany).not.toHaveBeenCalled();
    });
  });
});
