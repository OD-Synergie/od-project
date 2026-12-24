import { buildAccounts } from './data';
import type { Db } from './lib/client';
import type { Identity } from './lib/identity';
import { findUserIds } from './lib/lookup';

export interface SeedResult {
  table: string;
  created: number;
  skipped: number;
}

/** Table `User`, rôle USER. Idempotent : un email déjà présent est ignoré. */
export async function seedUsers(
  db: Db,
  identity: Identity,
  passwordHash: string,
  count: number,
): Promise<SeedResult> {
  const accounts = buildAccounts('user', count);
  const existing = await findUserIds(db, identity, accounts);
  const missing = accounts.filter((a) => !existing.has(a.email));

  for (const account of missing) {
    await db.user.create({
      data: {
        ...identity.userFields(account),
        password: passwordHash,
        role: 'USER',
        emailVerifiedAt: new Date(),
      },
    });
  }
  return {
    table: 'User (USER)',
    created: missing.length,
    skipped: existing.size,
  };
}
