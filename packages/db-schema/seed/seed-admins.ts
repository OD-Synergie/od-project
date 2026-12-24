import { buildAccounts } from './data';
import type { Db } from './lib/client';
import type { Identity } from './lib/identity';
import { findUserIds } from './lib/lookup';
import type { SeedResult } from './seed-users';

/** Table `User`, rôle ADMIN. Idempotent : un email déjà présent est ignoré. */
export async function seedAdmins(
  db: Db,
  identity: Identity,
  passwordHash: string,
  count: number,
): Promise<SeedResult> {
  const accounts = buildAccounts('admin', count);
  const existing = await findUserIds(db, identity, accounts);
  const missing = accounts.filter((a) => !existing.has(a.email));

  for (const account of missing) {
    await db.user.create({
      data: {
        ...identity.userFields(account),
        password: passwordHash,
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
      },
    });
  }
  return {
    table: 'User (ADMIN)',
    created: missing.length,
    skipped: existing.size,
  };
}
