import type { SeedAccount } from '../data';
import type { Db } from './client';
import type { Identity } from './identity';

/** `userId` des comptes de seed déjà en base, par email. Les absents sont omis. */
export async function findUserIds(
  db: Db,
  identity: Identity,
  accounts: SeedAccount[],
): Promise<Map<string, string>> {
  const byHash = new Map(
    accounts.map((a) => [identity.emailHash(a.email), a.email]),
  );
  const users = await db.user.findMany({
    where: { emailHash: { in: [...byHash.keys()] } },
    select: { id: true, emailHash: true },
  });
  return new Map(users.map((u) => [byHash.get(u.emailHash)!, u.id]));
}
