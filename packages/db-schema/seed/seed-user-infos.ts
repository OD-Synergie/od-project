import { buildAccounts } from './data';
import type { Db } from './lib/client';
import type { Identity } from './lib/identity';
import { findUserIds } from './lib/lookup';
import type { SeedResult } from './seed-users';

/**
 * Table `UserInfos` des utilisateurs de seed (genre, date de naissance).
 * Suppose que `seedUsers` a déjà tourné ; un utilisateur absent est ignoré.
 * Le consentement RGPD est accepté pour ne pas afficher la bannière en dev.
 */
export async function seedUserInfos(
  db: Db,
  identity: Identity,
  count: number,
): Promise<SeedResult> {
  const accounts = buildAccounts('user', count);
  const ids = await findUserIds(db, identity, accounts);
  const done = await db.userInfos.findMany({
    where: { userId: { in: [...ids.values()] } },
    select: { userId: true },
  });
  const hasInfos = new Set(done.map((i) => i.userId));

  let created = 0;
  for (const account of accounts) {
    const userId = ids.get(account.email);
    if (!userId || hasInfos.has(userId)) continue;
    await db.userInfos.create({
      data: {
        userId,
        gender: account.gender,
        ...identity.birthFields(account),
        rgpdConsent: true,
      },
    });
    created += 1;
  }
  return { table: 'UserInfos', created, skipped: accounts.length - created };
}
