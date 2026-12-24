import { createHash } from 'node:crypto';
import type { PrismaClient } from '@od-project/db-schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CODE_TTL_MS,
  OneTimeCodeService,
  type OneTimeCodeTable,
  type PrismaLikeClient,
} from './one-time-code.service';

const NOW = new Date('2030-01-02T12:00:00.000Z');
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function makeTable() {
  return {
    create: vi.fn().mockResolvedValue(undefined),
    findFirst: vi.fn().mockResolvedValue(null),
    count: vi.fn().mockResolvedValue(0),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
}
type FakeClient = { codes: ReturnType<typeof makeTable> };

class TestCodeService extends OneTimeCodeService {
  constructor(prisma: FakeClient) {
    super(prisma as unknown as PrismaClient);
  }
  protected table(client: PrismaLikeClient): OneTimeCodeTable {
    return (client as unknown as FakeClient).codes;
  }
}

describe('OneTimeCodeService', () => {
  let prisma: FakeClient;
  let tx: FakeClient;
  let service: TestCodeService;
  const asTx = () => tx as unknown as PrismaLikeClient;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    prisma = { codes: makeTable() };
    tx = { codes: makeTable() };
    service = new TestCodeService(prisma);
  });
  afterEach(() => vi.useRealTimers());

  it('generates zero-padded 6-digit codes with their SHA-256 hash', () => {
    // Une valeur sous 100000 (à compléter par des zéros) sort une fois sur dix.
    for (let i = 0; i < 200; i++) {
      const { code, codeHash } = service.generateCode();
      expect(code).toMatch(/^\d{6}$/);
      expect(codeHash).toBe(sha256(code));
    }
  });

  it('issue: invalidates the previous codes, then stores only the hash, valid 5 minutes', async () => {
    const issued = await service.issue('u1', asTx());

    const expiresAt = new Date(NOW.getTime() + 5 * 60 * 1000);
    expect(CODE_TTL_MS).toBe(5 * 60 * 1000);
    expect(issued).toEqual({
      code: expect.stringMatching(/^\d{6}$/) as string,
      expiresAt,
    });
    expect(tx.codes.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', usedAt: null },
      data: { usedAt: NOW },
    });
    expect(tx.codes.create).toHaveBeenCalledWith({
      data: { userId: 'u1', codeHash: sha256(issued.code), expiresAt },
    });
    expect(tx.codes.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.codes.create.mock.invocationCallOrder[0]!,
    );
    expect(prisma.codes.create).not.toHaveBeenCalled();
  });

  it.each([
    [4, false],
    [5, true],
    [6, true],
  ])('daily quota: %i codes over 24 h -> %s', async (issued, reached) => {
    prisma.codes.count.mockResolvedValue(issued);

    await expect(service.isDailyQuotaReached('u1')).resolves.toBe(reached);
    expect(prisma.codes.count).toHaveBeenCalledWith({
      where: {
        userId: 'u1',
        createdAt: { gte: new Date('2030-01-01T12:00:00.000Z') },
      },
    });
  });

  it.each([
    [0, false],
    [1, true],
  ])('hasUsableCode: %i usable code -> %s', async (count, usable) => {
    prisma.codes.count.mockResolvedValue(count);

    await expect(service.hasUsableCode('u1')).resolves.toBe(usable);
    expect(prisma.codes.count).toHaveBeenCalledWith({
      where: {
        userId: 'u1',
        usedAt: null,
        expiresAt: { gt: NOW },
        failedAttempts: { lt: 3 },
      },
    });
  });

  describe('match', () => {
    const active = {
      id: 'c1',
      codeHash: sha256('042817'),
      expiresAt: new Date(NOW.getTime() + 1),
    };

    it('returns the latest unused code when it is the right one, after counting an attempt', async () => {
      prisma.codes.findFirst.mockResolvedValue(active);

      await expect(service.match('u1', '042817')).resolves.toBe(active);
      expect(prisma.codes.findFirst).toHaveBeenCalledWith({
        where: { userId: 'u1', usedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, codeHash: true, expiresAt: true },
      });
      expect(prisma.codes.updateMany).toHaveBeenCalledWith({
        where: { id: 'c1', usedAt: null, failedAttempts: { lt: 3 } },
        data: { failedAttempts: { increment: 1 } },
      });
    });

    it('still accepts a code at the very instant it expires', async () => {
      const last = { ...active, expiresAt: NOW };
      prisma.codes.findFirst.mockResolvedValue(last);

      await expect(service.match('u1', '042817')).resolves.toBe(last);
    });

    it('refuses a wrong code, but counts the attempt', async () => {
      prisma.codes.findFirst.mockResolvedValue(active);

      await expect(service.match('u1', '000000')).resolves.toBeNull();
      expect(prisma.codes.updateMany).toHaveBeenCalledTimes(1);
    });

    it('refuses the right code once its attempts are used up', async () => {
      prisma.codes.findFirst.mockResolvedValue(active);
      prisma.codes.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.match('u1', '042817')).resolves.toBeNull();
    });

    it.each([
      ['no code', null],
      [
        'an expired code',
        { ...active, expiresAt: new Date(NOW.getTime() - 1) },
      ],
    ])('refuses %s without counting an attempt', async (_label, found) => {
      prisma.codes.findFirst.mockResolvedValue(found);

      await expect(service.match('u1', '042817')).resolves.toBeNull();
      expect(prisma.codes.updateMany).not.toHaveBeenCalled();
    });
  });

  it.each([
    [1, true],
    [0, false],
  ])('markUsed consumes only an unused code (%i row)', async (count, ok) => {
    prisma.codes.updateMany.mockResolvedValue({ count });

    await expect(service.markUsed('c1')).resolves.toBe(ok);
    expect(prisma.codes.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', usedAt: null },
      data: { usedAt: NOW },
    });
  });

  it('works on the given transaction', async () => {
    await service.isDailyQuotaReached('u1', asTx());
    await service.hasUsableCode('u1', asTx());
    await service.markUsed('c1', asTx());
    await service.invalidateAllForUser('u1', asTx());

    expect(tx.codes.count).toHaveBeenCalledTimes(2);
    expect(tx.codes.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.codes.count).not.toHaveBeenCalled();
    expect(prisma.codes.updateMany).not.toHaveBeenCalled();
  });
});
