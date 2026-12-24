import { describe, it, expect, vi } from 'vitest';
import { resetDatabase } from './reset';
import type { Db } from './lib/client';

function fakeDb(counts = { user: 22, outbox: 3, auditLog: 7 }) {
  const calls: string[] = [];
  const table = (name: keyof typeof counts) => ({
    deleteMany: vi.fn(async (args?: unknown) => {
      calls.push(name);
      expect(args).toBeUndefined(); // aucun filtre : on vide TOUT
      return { count: counts[name] };
    }),
  });
  const db = {
    user: table('user'),
    outbox: table('outbox'),
    auditLog: table('auditLog'),
  } as unknown as Db;
  return { db, calls };
}

describe('resetDatabase', () => {
  it('deletes every user, outbox event and audit row (no filter)', async () => {
    const { db, calls } = fakeDb();
    await resetDatabase(db);
    expect(calls.sort()).toEqual(['auditLog', 'outbox', 'user']);
  });

  it('reports how many rows were removed from each table', async () => {
    const { db } = fakeDb({ user: 22, outbox: 3, auditLog: 7 });
    expect(await resetDatabase(db)).toEqual({
      users: 22,
      outbox: 3,
      auditLogs: 7,
    });
  });

  it('works on an already empty database', async () => {
    const { db } = fakeDb({ user: 0, outbox: 0, auditLog: 0 });
    expect(await resetDatabase(db)).toEqual({
      users: 0,
      outbox: 0,
      auditLogs: 0,
    });
  });
});
