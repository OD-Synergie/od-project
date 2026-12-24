import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createEncryption, type Encryption } from '@od-project/encryption';
import { runReencryption, type ReencryptionDb } from './reencrypt';

const OLD_KEY =
  '1f2e3d4c5b6a79880a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef';
const NEW_KEY =
  'e102a78ac5887d39569c30527165c65fc1db8348cb12ad8958289cd11377ff87';

// Lignes de tables différentes, au contenu libre.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
interface FindArgs {
  cursor?: Row;
  skip?: number;
  take: number;
}

/** Table en mémoire avec la pagination par curseur que Prisma fournit. */
function fakeTable(rows: Row[], key = 'id') {
  return {
    rows,
    findMany: vi.fn(async (args: FindArgs) => {
      const sorted = [...rows].sort((a, b) => a[key].localeCompare(b[key]));
      const { cursor } = args;
      const start = cursor
        ? sorted.findIndex((r) => r[key] === cursor[key]) + (args.skip ?? 0)
        : 0;
      return sorted.slice(start, start + args.take).map((r) => ({ ...r }));
    }),
    // Comme Prisma : n'écrit que les lignes qui satisfont TOUT le `where`
    // (égalité, ou filtre JSON `{ path, equals }`) et renvoie leur nombre.
    updateMany: vi.fn(async (args: { where: Row; data: Row }) => {
      const matches = rows.filter((r) =>
        Object.entries(args.where).every(([field, expected]) =>
          expected && typeof expected === 'object' && 'path' in expected
            ? r[field]?.[expected.path[0]] === expected.equals
            : r[field] === expected,
        ),
      );
      matches.forEach((r) => Object.assign(r, args.data));
      return { count: matches.length };
    }),
  };
}

describe('runReencryption', () => {
  let oldEnc: Encryption;
  let enc: Encryption;
  let users: ReturnType<typeof fakeTable>;
  let userInfos: ReturnType<typeof fakeTable>;
  let outbox: ReturnType<typeof fakeTable>;
  let audit: ReturnType<typeof fakeTable>;
  let totp: ReturnType<typeof fakeTable>;
  let db: ReencryptionDb;

  beforeEach(() => {
    oldEnc = createEncryption({ key: OLD_KEY, enabled: true, keyVersion: 1 });
    // v2 courante, v1 gardée pour déchiffrer pendant la migration.
    enc = createEncryption({
      key: NEW_KEY,
      enabled: true,
      keyVersion: 2,
      previousKeys: { 1: OLD_KEY },
    });
    users = fakeTable([
      {
        id: 'u1',
        firstName: oldEnc.encrypt('Alice'),
        lastName: oldEnc.encrypt('Dupont'),
        email: oldEnc.encrypt('alice@example.com'),
      },
      {
        id: 'u2',
        firstName: enc.encrypt('Bob'),
        lastName: enc.encrypt('Martin'),
        email: enc.encrypt('bob@example.com'),
      },
      // Données écrites en mode clair : jamais touchées.
      { id: 'u3', firstName: 'Carol', lastName: 'Clair', email: 'c@x.fr' },
    ]);
    // Date de naissance chiffrée : clé primaire `userId` (pas `id`).
    userInfos = fakeTable(
      [
        { userId: 'u1', birthdate: oldEnc.encrypt('1990-05-14') },
        { userId: 'u2', birthdate: enc.encrypt('1985-12-01') },
        { userId: 'u3', birthdate: '1970-01-31' }, // écrit en mode clair
      ],
      'userId',
    );
    outbox = fakeTable([
      {
        id: 'o1',
        payload: {
          userId: 'u1',
          __enc: oldEnc.encrypt(JSON.stringify({ otp: '123456' })),
        },
      },
      { id: 'o2', payload: { userId: 'u3', email: 'clair@x.fr' } },
      { id: 'o3', payload: null },
    ]);
    audit = fakeTable([
      { id: 'a1', ip: oldEnc.encrypt('203.0.113.7') },
      { id: 'a2', ip: null },
      { id: 'a3', ip: enc.encrypt('198.51.100.2') },
    ]);
    // Secret TOTP chiffré : clé primaire `userId`.
    totp = fakeTable(
      [
        {
          userId: 'u1',
          secret: oldEnc.encrypt('GEZDGNBVGY3TQOJQ'),
          pendingSecret: oldEnc.encrypt('JBSWY3DPEHPK3PXP'),
        },
        { userId: 'u3', secret: 'MZXW6YTBOI', pendingSecret: null }, // écrit en mode clair
      ],
      'userId',
    );
    db = {
      user: users,
      userInfos,
      outbox,
      auditLog: audit,
      totpCredential: totp,
    } as unknown as ReencryptionDb;
  });

  it('re-encrypts the TOTP secret and keeps clear-mode secrets untouched', async () => {
    await runReencryption(db, enc, { currentVersion: 2 });

    expect(enc.keyVersionOf(totp.rows[0].secret)).toBe(2);
    expect(enc.decrypt(totp.rows[0].secret)).toBe('GEZDGNBVGY3TQOJQ');
    expect(enc.keyVersionOf(totp.rows[0].pendingSecret)).toBe(2);
    expect(enc.decrypt(totp.rows[0].pendingSecret)).toBe('JBSWY3DPEHPK3PXP');
    expect(totp.rows[1].secret).toBe('MZXW6YTBOI');
    expect(totp.updateMany).toHaveBeenCalledTimes(1);
  });

  it('rewrites old-version values with the current key', async () => {
    await runReencryption(db, enc, { currentVersion: 2 });

    const u1 = users.rows[0];
    expect(enc.keyVersionOf(u1.firstName)).toBe(2);
    expect(enc.decrypt(u1.firstName)).toBe('Alice');
    expect(enc.decrypt(u1.lastName)).toBe('Dupont');
    expect(enc.decrypt(u1.email)).toBe('alice@example.com');
    expect(enc.keyVersionOf(audit.rows[0].ip)).toBe(2);
    expect(enc.decrypt(audit.rows[0].ip)).toBe('203.0.113.7');
  });

  it('re-encrypts the full birthdate and keeps clear-mode values untouched', async () => {
    await runReencryption(db, enc, { currentVersion: 2 });

    const [u1, u2, u3] = userInfos.rows;
    expect(enc.keyVersionOf(u1.birthdate)).toBe(2);
    expect(enc.decrypt(u1.birthdate)).toBe('1990-05-14');
    expect(enc.decrypt(u2.birthdate)).toBe('1985-12-01');
    expect(u3.birthdate).toBe('1970-01-31');
    expect(userInfos.updateMany).toHaveBeenCalledTimes(1);
    expect(userInfos.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', birthdate: expect.stringMatching(/^v1:/) },
      data: { birthdate: expect.stringMatching(/^v2:/) },
    });
  });

  it('pages UserInfos by userId (its primary key) across batches', async () => {
    userInfos = fakeTable(
      Array.from({ length: 5 }, (_, i) => ({
        userId: `u${i}`,
        birthdate: oldEnc.encrypt(`199${i}-01-01`),
      })),
      'userId',
    );
    db = {
      user: fakeTable([]),
      userInfos,
      outbox: fakeTable([]),
      auditLog: fakeTable([]),
      totpCredential: fakeTable([], 'userId'),
    } as unknown as ReencryptionDb;

    const results = await runReencryption(db, enc, {
      currentVersion: 2,
      batchSize: 2,
    });

    expect(results[1]).toMatchObject({ scanned: 5, reencrypted: 5 });
    expect(
      userInfos.rows.every((r) => enc.keyVersionOf(r.birthdate) === 2),
    ).toBe(true);
  });

  it('re-seals the outbox envelope and keeps the rest of the payload', async () => {
    await runReencryption(db, enc, { currentVersion: 2 });

    const payload = outbox.rows[0].payload;
    expect(payload.userId).toBe('u1');
    expect(enc.keyVersionOf(payload.__enc)).toBe(2);
    expect(JSON.parse(enc.decrypt(payload.__enc))).toEqual({ otp: '123456' });
  });

  it('leaves up-to-date, clear-mode and empty values untouched', async () => {
    const before = JSON.stringify([
      users.rows[1],
      users.rows[2],
      audit.rows[1],
      audit.rows[2],
      outbox.rows[1],
      outbox.rows[2],
    ]);

    await runReencryption(db, enc, { currentVersion: 2 });

    const after = JSON.stringify([
      users.rows[1],
      users.rows[2],
      audit.rows[1],
      audit.rows[2],
      outbox.rows[1],
      outbox.rows[2],
    ]);
    expect(after).toBe(before);
    expect(users.updateMany).toHaveBeenCalledTimes(1);
    expect(outbox.updateMany).toHaveBeenCalledTimes(1);
    expect(audit.updateMany).toHaveBeenCalledTimes(1);
  });

  it('reports scanned and re-encrypted counts per target', async () => {
    const results = await runReencryption(db, enc, { currentVersion: 2 });

    expect(results).toEqual([
      {
        target: 'User (firstName, lastName, email)',
        scanned: 3,
        reencrypted: 1,
        conflicts: 0,
      },
      {
        target: 'UserInfos (birthdate)',
        scanned: 3,
        reencrypted: 1,
        conflicts: 0,
      },
      {
        target: 'Outbox (payload.__enc)',
        scanned: 3,
        reencrypted: 1,
        conflicts: 0,
      },
      { target: 'AuditLog (ip)', scanned: 3, reencrypted: 1, conflicts: 0 },
      {
        target: 'TotpCredential (secret, pendingSecret)',
        scanned: 2,
        reencrypted: 1,
        conflicts: 0,
      },
    ]);
  });

  it('is idempotent: a second run changes nothing', async () => {
    await runReencryption(db, enc, { currentVersion: 2 });
    users.updateMany.mockClear();
    userInfos.updateMany.mockClear();
    outbox.updateMany.mockClear();
    audit.updateMany.mockClear();
    totp.updateMany.mockClear();

    const results = await runReencryption(db, enc, { currentVersion: 2 });

    expect(results.map((r) => r.reencrypted)).toEqual([0, 0, 0, 0, 0]);
    expect(totp.updateMany).not.toHaveBeenCalled();
    expect(users.updateMany).not.toHaveBeenCalled();
    expect(userInfos.updateMany).not.toHaveBeenCalled();
    expect(outbox.updateMany).not.toHaveBeenCalled();
    expect(audit.updateMany).not.toHaveBeenCalled();
  });

  it('dry run counts what would change without writing anything', async () => {
    const snapshot = JSON.stringify([
      users.rows,
      userInfos.rows,
      outbox.rows,
      audit.rows,
    ]);

    const results = await runReencryption(db, enc, {
      currentVersion: 2,
      dryRun: true,
    });

    expect(results.map((r) => r.reencrypted)).toEqual([1, 1, 1, 1, 1]);
    expect(totp.updateMany).not.toHaveBeenCalled();
    expect(users.updateMany).not.toHaveBeenCalled();
    expect(userInfos.updateMany).not.toHaveBeenCalled();
    expect(outbox.updateMany).not.toHaveBeenCalled();
    expect(audit.updateMany).not.toHaveBeenCalled();
    expect(
      JSON.stringify([users.rows, userInfos.rows, outbox.rows, audit.rows]),
    ).toBe(snapshot);
  });

  it('walks every row across several pages', async () => {
    users = fakeTable(
      Array.from({ length: 7 }, (_, i) => ({
        id: `u${i}`,
        firstName: oldEnc.encrypt(`N${i}`),
        lastName: oldEnc.encrypt('L'),
        email: oldEnc.encrypt(`e${i}@x.fr`),
      })),
    );
    db = {
      user: users,
      userInfos: fakeTable([], 'userId'),
      outbox: fakeTable([]),
      auditLog: fakeTable([]),
      totpCredential: fakeTable([], 'userId'),
    } as unknown as ReencryptionDb;

    const [usersResult] = await runReencryption(db, enc, {
      currentVersion: 2,
      batchSize: 3,
    });

    expect(usersResult).toMatchObject({ scanned: 7, reencrypted: 7 });
    expect(users.findMany).toHaveBeenCalledTimes(4); // 3 + 3 + 1 + page vide
    expect(users.rows.every((r) => enc.keyVersionOf(r.firstName) === 2)).toBe(
      true,
    );
  });

  describe('concurrent changes while the tool runs', () => {
    /** Simule l'application qui modifie `row` APRÈS sa lecture par l'outil. */
    function changeAfterRead(
      table: ReturnType<typeof fakeTable>,
      mutate: () => void,
    ) {
      const read = table.findMany.getMockImplementation()!;
      table.findMany.mockImplementationOnce(async (args) => {
        const result = await read(args);
        mutate();
        return result;
      });
    }

    it('never overwrites a value the app changed after it was read', async () => {
      const durand = enc.encrypt('Durand');
      changeAfterRead(users, () => {
        users.rows[0].lastName = durand;
      });

      const [usersResult] = await runReencryption(db, enc, {
        currentVersion: 2,
      });

      // La modification de l'application est intacte (pas écrasée par « Dupont »).
      expect(enc.decrypt(users.rows[0].lastName)).toBe('Durand');
      // La ligne est laissée telle quelle, signalée, et non comptée comme migrée.
      expect(usersResult).toMatchObject({ reencrypted: 0, conflicts: 1 });
      expect(enc.keyVersionOf(users.rows[0].firstName)).toBe(1);
    });

    it('picks the skipped row up on the next run', async () => {
      changeAfterRead(users, () => {
        users.rows[0].lastName = enc.encrypt('Durand');
      });
      await runReencryption(db, enc, { currentVersion: 2 });

      const [usersResult] = await runReencryption(db, enc, {
        currentVersion: 2,
      });

      expect(usersResult).toMatchObject({ reencrypted: 1, conflicts: 0 });
      expect(enc.keyVersionOf(users.rows[0].firstName)).toBe(2);
      expect(enc.decrypt(users.rows[0].firstName)).toBe('Alice');
      expect(enc.decrypt(users.rows[0].lastName)).toBe('Durand');
    });

    it('guards birthdate, audit IP, the outbox envelope and the TOTP secret the same way', async () => {
      changeAfterRead(userInfos, () => {
        userInfos.rows[0].birthdate = enc.encrypt('1991-06-15');
      });
      changeAfterRead(audit, () => {
        audit.rows[0].ip = enc.encrypt('192.0.2.1');
      });
      changeAfterRead(totp, () => {
        totp.rows[0].secret = enc.encrypt('NEWSECRET');
      });
      changeAfterRead(outbox, () => {
        // Nouvel objet (les lignes lues partagent la référence du payload).
        outbox.rows[0].payload = {
          ...outbox.rows[0].payload,
          __enc: enc.encrypt('{"otp":"999999"}'),
        };
      });

      const results = await runReencryption(db, enc, { currentVersion: 2 });

      expect(results.map((r) => r.conflicts)).toEqual([0, 1, 1, 1, 1]);
      expect(enc.decrypt(totp.rows[0].secret)).toBe('NEWSECRET');
      expect(enc.decrypt(userInfos.rows[0].birthdate)).toBe('1991-06-15');
      expect(enc.decrypt(audit.rows[0].ip)).toBe('192.0.2.1');
      expect(enc.decrypt(outbox.rows[0].payload.__enc)).toBe(
        '{"otp":"999999"}',
      );
    });

    it('does not count a conflict in dry run (nothing is written)', async () => {
      const results = await runReencryption(db, enc, {
        currentVersion: 2,
        dryRun: true,
      });

      expect(results.map((r) => r.conflicts)).toEqual([0, 0, 0, 0, 0]);
    });
  });

  it('aborts loudly when the old key is no longer available', async () => {
    const noOldKey = createEncryption({
      key: NEW_KEY,
      enabled: true,
      keyVersion: 2,
    });

    await expect(
      runReencryption(db, noOldKey, { currentVersion: 2 }),
    ).rejects.toThrow(/No encryption key available for version v1/);
    expect(users.updateMany).not.toHaveBeenCalled();
  });
});
