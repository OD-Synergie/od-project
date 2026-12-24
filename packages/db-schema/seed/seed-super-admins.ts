import { buildAccounts } from './data';
import type { Db } from './lib/client';
import type { Identity } from './lib/identity';
import { findUserIds } from './lib/lookup';
import { randomTotpSecret } from './lib/totp';
import type { SeedResult } from './seed-users';

/** Comptes de seed promus super administrateurs : admin1 et admin2. */
export const SEED_SUPER_ADMINS = 2;

/**
 * Super administrateurs de dev (admin1, admin2) avec une application
 * d'authentification déjà activée (secret aléatoire, chiffré comme le back) :
 * leur code s'obtient avec `pnpm dev:totp <email>`. Les autres admins restent
 * au code par mail et devront activer leur application à la connexion.
 * Idempotent : un compte qui a déjà un TOTP confirmé est ignoré.
 */
export async function seedSuperAdmins(
  db: Db,
  identity: Identity,
  adminCount: number,
): Promise<SeedResult> {
  const accounts = buildAccounts(
    'admin',
    Math.min(SEED_SUPER_ADMINS, adminCount),
  );
  const ids = [...(await findUserIds(db, identity, accounts)).values()];
  const enrolled = await db.totpCredential.findMany({
    where: { userId: { in: ids }, confirmedAt: { not: null } },
    select: { userId: true },
  });
  const done = new Set(enrolled.map((c) => c.userId));
  const missing = ids.filter((id) => !done.has(id));

  for (const userId of missing) {
    const secret = identity.totpSecret(randomTotpSecret());
    await db.$transaction([
      db.totpCredential.upsert({
        where: { userId },
        create: { userId, secret, confirmedAt: new Date() },
        update: {
          secret,
          pendingSecret: null,
          confirmedAt: new Date(),
          lastUsedStep: null,
          failedAttempts: 0,
        },
      }),
      db.user.update({
        where: { id: userId },
        data: { isSuperAdmin: true, twoFactorMethod: 'TOTP' },
      }),
    ]);
  }
  return {
    table: 'TotpCredential (super admins)',
    created: missing.length,
    skipped: done.size,
  };
}
