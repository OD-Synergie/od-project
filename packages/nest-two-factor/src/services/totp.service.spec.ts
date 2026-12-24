import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PrismaClient } from '@od-project/db-schema';
import { createEncryption } from '@od-project/encryption';
import { TotpService } from './totp.service';
import { base32Decode, hotp, timeStep } from '../totp/totp';
import {
  InvalidTotpCodeException,
  TotpAdminOnlyException,
  TotpAlreadyEnabledException,
  TotpNotEnabledException,
} from '../exceptions/totp.exceptions';
import type { TwoFactorOptions } from '../two-factor.types';

const KEY = 'a'.repeat(64);
const INDEX_KEY = 'b'.repeat(64);
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const NEW_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const NOW = new Date('2026-12-17T10:00:00.000Z');
const STEP = timeStep(NOW.getTime());
const codeAt = (step: number, secret = SECRET) =>
  hotp(base32Decode(secret), step);

type Fn = ReturnType<typeof vi.fn>;

interface Row {
  userId: string;
  secret: string;
  pendingSecret: string | null;
  confirmedAt: Date | null;
  lastUsedStep: number | null;
  failedAttempts: number;
}

/** Erreur Prisma simulée. */
const prismaError = (code: string) => Object.assign(new Error(code), { code });

describe('TotpService', () => {
  const options: TwoFactorOptions = {
    trustHours: 18,
    adminTrustHours: 9,
    totpIssuer: 'OD Project',
    encryption: { key: KEY, indexKey: INDEX_KEY, enabled: true },
  };
  const cipher = createEncryption(options.encryption);
  const admin = { id: 'u1', role: 'ADMIN', email: 'admin@test.com' };

  let row: Row | null;
  let totpCredential: {
    findUnique: Fn;
    update: Fn;
    updateMany: Fn;
    create: Fn;
    deleteMany: Fn;
  };
  let tx: {
    totpCredential: { updateMany: Fn };
    user: { update: Fn };
  };
  let prisma: { totpCredential: typeof totpCredential; $transaction: Fn };
  let service: TotpService;

  function givenRow(overrides: Partial<Row> = {}) {
    row = {
      userId: 'u1',
      secret: cipher.encrypt(SECRET),
      pendingSecret: null,
      confirmedAt: new Date('2026-12-01T00:00:00.000Z'),
      lastUsedStep: null,
      failedAttempts: 0,
      ...overrides,
    };
  }

  /** Écritures conditionnelles simulées sur la ligne en mémoire. */
  function applyUpdateMany(args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) {
    if (!row) return { count: 0 };
    const where = args.where as {
      confirmedAt?: null | { not: null };
      pendingSecret?: string;
      OR?: unknown;
    };
    if (where.confirmedAt === null && row.confirmedAt !== null) {
      return { count: 0 };
    }
    if (
      where.confirmedAt &&
      typeof where.confirmedAt === 'object' &&
      row.confirmedAt === null
    ) {
      return { count: 0 };
    }
    if (
      where.pendingSecret !== undefined &&
      row.pendingSecret !== where.pendingSecret
    ) {
      return { count: 0 };
    }
    const data = args.data as Partial<Row>;
    if (where.OR && data.lastUsedStep !== undefined) {
      const last = row.lastUsedStep;
      if (last !== null && last >= (data.lastUsedStep as number)) {
        return { count: 0 };
      }
    }
    Object.assign(row, data);
    return { count: 1 };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    row = null;
    totpCredential = {
      findUnique: vi.fn(async () => (row ? { ...row } : null)),
      // consumeAttempt : update conditionnel atomique, P2025 sans cible.
      update: vi.fn(async () => {
        if (!row || row.failedAttempts >= TotpService.MAX_FAILED_ATTEMPTS) {
          throw prismaError('P2025');
        }
        row.failedAttempts += 1;
        return { failedAttempts: row.failedAttempts };
      }),
      updateMany: vi.fn(async (args) => applyUpdateMany(args)),
      create: vi.fn(
        async (args: { data: { userId: string; secret: string } }) => {
          if (row) throw prismaError('P2002');
          givenRow({ ...args.data, confirmedAt: null });
        },
      ),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    tx = {
      totpCredential: {
        updateMany: vi.fn(async (args) => applyUpdateMany(args)),
      },
      user: { update: vi.fn() },
    };
    prisma = {
      totpCredential,
      $transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
    };
    service = new TotpService(prisma as unknown as PrismaClient, options);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('startEnrollment', () => {
    it('creates an encrypted secret and returns it with the otpauth URI', async () => {
      const result = await service.startEnrollment(admin);

      expect(result.secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(result.otpauthUri).toBe(
        `otpauth://totp/OD%20Project:admin%40test.com?secret=${result.secret}&issuer=OD+Project&algorithm=SHA1&digits=6&period=30`,
      );
      expect(row?.secret).toMatch(/^v\d+:/);
      expect(cipher.decrypt(row!.secret)).toBe(result.secret);
      expect(row?.confirmedAt).toBeNull();
    });

    it('is reserved to administrators', async () => {
      await expect(
        service.startEnrollment({ ...admin, role: 'USER' }),
      ).rejects.toBeInstanceOf(TotpAdminOnlyException);
      expect(totpCredential.create).not.toHaveBeenCalled();
    });

    it('replaces an enrollment that was never confirmed', async () => {
      givenRow({ confirmedAt: null, failedAttempts: 3, lastUsedStep: 7 });
      const result = await service.startEnrollment(admin);

      expect(cipher.decrypt(row!.secret)).toBe(result.secret);
      expect(row).toMatchObject({ failedAttempts: 0, lastUsedStep: null });
      expect(totpCredential.create).not.toHaveBeenCalled();
    });

    it('only touches an unconfirmed enrollment of this account', async () => {
      await service.startEnrollment(admin);

      expect(totpCredential.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'u1', confirmedAt: null } }),
      );
    });

    it('never replaces a confirmed app, even when a confirmation races in', async () => {
      givenRow();
      const before = row!.secret;

      await expect(service.startEnrollment(admin)).rejects.toBeInstanceOf(
        TotpAlreadyEnabledException,
      );
      expect(row!.secret).toBe(before);
      expect(row!.confirmedAt).not.toBeNull();
    });

    it('rethrows an unexpected creation error', async () => {
      totpCredential.create.mockRejectedValueOnce(new Error('db down'));
      await expect(service.startEnrollment(admin)).rejects.toThrow('db down');
    });

    it('rethrows a creation error that carries no code', async () => {
      totpCredential.create.mockRejectedValueOnce(null);
      await expect(service.startEnrollment(admin)).rejects.toBeNull();
    });
  });

  describe('confirmEnrollment', () => {
    beforeEach(() => givenRow({ confirmedAt: null }));

    it('confirms with a correct code and switches the account to TOTP', async () => {
      await service.confirmEnrollment('u1', codeAt(STEP));

      expect(row?.confirmedAt).toEqual(NOW);
      expect(row?.lastUsedStep).toBe(STEP);
      expect(tx.totpCredential.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1', confirmedAt: null },
        data: { confirmedAt: NOW },
      });
      expect(tx.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { twoFactorMethod: 'TOTP' },
      });
    });

    it('rejects a wrong code without confirming', async () => {
      await expect(
        service.confirmEnrollment('u1', '000000'),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(totpCredential.deleteMany).not.toHaveBeenCalled();
      expect(row?.failedAttempts).toBe(1);
    });

    it('rejects when nothing is pending', async () => {
      row = null;
      await expect(
        service.confirmEnrollment('u1', codeAt(STEP)),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
    });

    it('drops the pending enrollment at the failure cap', async () => {
      row!.failedAttempts = TotpService.MAX_FAILED_ATTEMPTS - 1;
      await expect(
        service.confirmEnrollment('u1', '000000'),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
      expect(totpCredential.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'u1', confirmedAt: null },
      });
    });

    it('fails if a concurrent request confirmed first', async () => {
      tx.totpCredential.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(
        service.confirmEnrollment('u1', codeAt(STEP)),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });
  });

  describe('verify', () => {
    beforeEach(() => givenRow());

    it('accepts the current code and resets the failures', async () => {
      row!.failedAttempts = 3;
      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'valid',
        via: 'totp',
      });
      expect(row).toMatchObject({ failedAttempts: 0, lastUsedStep: STEP });
      expect(totpCredential.findUnique).toHaveBeenCalledWith({
        where: { userId: 'u1' },
        select: {
          userId: true,
          secret: true,
          pendingSecret: true,
          confirmedAt: true,
          lastUsedStep: true,
        },
      });
      expect(totpCredential.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 'u1',
          OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: STEP } }],
        },
        data: { lastUsedStep: STEP, failedAttempts: 0 },
      });
    });

    it('rejects a code that a concurrent request accepted first', async () => {
      // Lu avant que la requête simultanée n'enregistre le même pas.
      totpCredential.findUnique.mockResolvedValueOnce({ ...row });
      row!.lastUsedStep = STEP;

      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'invalid',
      });
    });

    it('rejects the same code twice (replay)', async () => {
      await service.verify('u1', codeAt(STEP));
      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'invalid',
      });
    });

    it('counts the attempt atomically before comparing', async () => {
      await service.verify('u1', '000000');
      expect(totpCredential.update).toHaveBeenCalledWith({
        where: {
          userId: 'u1',
          failedAttempts: { lt: TotpService.MAX_FAILED_ATTEMPTS },
        },
        data: { failedAttempts: { increment: 1 } },
        select: { failedAttempts: true },
      });
      expect(row?.failedAttempts).toBe(1);
    });

    it('locks at the fifth consecutive failure', async () => {
      for (let i = 1; i < TotpService.MAX_FAILED_ATTEMPTS; i++) {
        await expect(service.verify('u1', '000000')).resolves.toEqual({
          status: 'invalid',
        });
      }
      await expect(service.verify('u1', '000000')).resolves.toEqual({
        status: 'locked',
      });
    });

    it('stays locked, even with the right code, until the failures are reset', async () => {
      row!.failedAttempts = TotpService.MAX_FAILED_ATTEMPTS;
      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'locked',
      });

      await service.resetFailures('u1');
      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'valid',
        via: 'totp',
      });
    });

    it('rethrows an unexpected error while counting the attempt', async () => {
      totpCredential.update.mockRejectedValueOnce(new Error('db down'));
      await expect(service.verify('u1', codeAt(STEP))).rejects.toThrow(
        'db down',
      );
    });

    it('rethrows an error that carries no code while counting the attempt', async () => {
      totpCredential.update.mockRejectedValueOnce(null);
      await expect(service.verify('u1', codeAt(STEP))).rejects.toBeNull();
    });

    it('is invalid without a confirmed app', async () => {
      givenRow({ confirmedAt: null });
      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'invalid',
      });
    });

    it('works with encryption disabled (secret stored in clear)', async () => {
      service = new TotpService(prisma as unknown as PrismaClient, {
        ...options,
        encryption: { key: '', enabled: false },
      });
      givenRow({ secret: SECRET });
      await expect(service.verify('u1', codeAt(STEP))).resolves.toEqual({
        status: 'valid',
        via: 'totp',
      });
    });
  });

  describe('replacement (new phone)', () => {
    beforeEach(() => givenRow());

    it('needs a code of the current app, then holds a new secret aside', async () => {
      const result = await service.startReplacement(admin, codeAt(STEP));

      expect(cipher.decrypt(row!.pendingSecret!)).toBe(result.secret);
      expect(cipher.decrypt(row!.secret)).toBe(SECRET);
      expect(result.otpauthUri).toContain(`secret=${result.secret}`);
      expect(totpCredential.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1', confirmedAt: { not: null } },
        data: { pendingSecret: expect.any(String) },
      });
    });

    it('refuses to start with a wrong code of the current app', async () => {
      await expect(
        service.startReplacement(admin, '000000'),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
      expect(row!.pendingSecret).toBeNull();
    });

    it('refuses to start without an enabled app', async () => {
      givenRow({ confirmedAt: null });
      await expect(
        service.startReplacement(admin, codeAt(STEP)),
      ).rejects.toBeInstanceOf(TotpNotEnabledException);
    });

    it('installs the new secret with a code of the new app, even within the same 30 s', async () => {
      await service.verify('u1', codeAt(STEP));
      row!.pendingSecret = cipher.encrypt(NEW_SECRET);

      await service.confirmReplacement('u1', codeAt(STEP, NEW_SECRET));

      expect(cipher.decrypt(row!.secret)).toBe(NEW_SECRET);
      expect(row).toMatchObject({
        pendingSecret: null,
        lastUsedStep: STEP,
        failedAttempts: 0,
      });
    });

    it('keeps the old app on a wrong code of the new one', async () => {
      row!.pendingSecret = cipher.encrypt(NEW_SECRET);

      await expect(
        service.confirmReplacement('u1', codeAt(STEP)),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
      expect(cipher.decrypt(row!.secret)).toBe(SECRET);
      expect(row!.pendingSecret).not.toBeNull();
    });

    it('drops the pending secret at the failure cap', async () => {
      row!.pendingSecret = cipher.encrypt(NEW_SECRET);
      row!.failedAttempts = TotpService.MAX_FAILED_ATTEMPTS - 1;

      await expect(
        service.confirmReplacement('u1', '000000'),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
      expect(row!.pendingSecret).toBeNull();
      expect(totpCredential.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u1' },
        data: { pendingSecret: null },
      });
    });

    it('rejects a confirmation without any app', async () => {
      row = null;
      await expect(
        service.confirmReplacement('u1', codeAt(STEP)),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
    });

    it('rejects a confirmation with nothing pending', async () => {
      await expect(
        service.confirmReplacement('u1', codeAt(STEP)),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
    });

    it('does not install the new secret twice under concurrency', async () => {
      row!.pendingSecret = cipher.encrypt(NEW_SECRET);
      // Lu avant qu'une requête simultanée ne l'installe.
      totpCredential.findUnique.mockResolvedValueOnce({ ...row });
      row!.pendingSecret = null;

      await expect(
        service.confirmReplacement('u1', codeAt(STEP, NEW_SECRET)),
      ).rejects.toBeInstanceOf(InvalidTotpCodeException);
    });
  });

  it('removes the app inside the given transaction', async () => {
    const other = {
      totpCredential: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      user: { updateMany: vi.fn() },
    };
    await expect(service.remove('u1', other as never)).resolves.toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(other.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { twoFactorMethod: 'EMAIL' },
    });
  });

  it('removes the app in its own transaction when none is given', async () => {
    const own = {
      totpCredential: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      user: { updateMany: vi.fn() },
    };
    prisma.$transaction.mockImplementationOnce(
      async (cb: (t: unknown) => unknown) => cb(own),
    );

    await expect(service.remove('u1')).resolves.toBe(true);
    expect(own.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { twoFactorMethod: 'EMAIL' },
    });
  });

  it('resets the failures of this account only', async () => {
    givenRow({ failedAttempts: 4 });
    await service.resetFailures('u1');

    expect(totpCredential.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      data: { failedAttempts: 0 },
    });
    expect(row?.failedAttempts).toBe(0);
  });

  it('tells whether an app is enabled', async () => {
    await expect(service.isEnabled('u1')).resolves.toBe(false);
    givenRow({ confirmedAt: null });
    await expect(service.isEnabled('u1')).resolves.toBe(false);
    givenRow();
    await expect(service.isEnabled('u1')).resolves.toBe(true);
  });
});
