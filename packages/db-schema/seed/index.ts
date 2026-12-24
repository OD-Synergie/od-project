import { SEED_PASSWORD, DEFAULT_COUNT, parseCount } from './data';
import { createClient } from './lib/client';
import { assertSafeTarget, loadEnv, resolveDatabaseUrl } from './lib/env';
import { createIdentity, hashPassword } from './lib/identity';
import { resetDatabase } from './reset';
import { seedAdmins } from './seed-admins';
import { seedSuperAdmins } from './seed-super-admins';
import { seedUserInfos } from './seed-user-infos';
import { seedUsers, type SeedResult } from './seed-users';

const COMMANDS = ['all', 'users', 'user-infos', 'admins'] as const;
type Command = (typeof COMMANDS)[number];

const USAGE = `Usage: seed <${COMMANDS.join('|')}> [--reset]
  SEED_USERS / SEED_ADMINS : nombre de comptes (défaut ${DEFAULT_COUNT} chacun)
  --reset : VIDE d'abord la base de dev (tous les comptes, outbox, journal d'audit)`;

function parseCommand(arg: string | undefined): Command {
  if (!COMMANDS.includes(arg as Command)) {
    throw new Error(`Unknown command "${arg ?? ''}"\n${USAGE}`);
  }
  return arg as Command;
}

const wants = (command: Command, ...names: Command[]) =>
  command === 'all' || names.includes(command);

async function main(argv: string[]): Promise<void> {
  const command = parseCommand(argv.find((a) => !a.startsWith('--')));
  loadEnv();
  const databaseUrl = resolveDatabaseUrl();
  assertSafeTarget(databaseUrl);

  const users = parseCount(process.env.SEED_USERS, DEFAULT_COUNT, 'SEED_USERS');
  const admins = parseCount(
    process.env.SEED_ADMINS,
    DEFAULT_COUNT,
    'SEED_ADMINS',
  );
  const identity = createIdentity();
  const db = createClient(databaseUrl);

  try {
    if (argv.includes('--reset')) {
      const r = await resetDatabase(db);
      console.log(
        `- reset: ${r.users} comptes, ${r.outbox} events outbox, ${r.auditLogs} lignes d'audit supprimés`,
      );
    }
    const results: SeedResult[] = [];
    // Un seul hash pour tous les comptes : même mot de passe, et Argon2 est lent.
    const hash = await hashPassword(SEED_PASSWORD);
    if (wants(command, 'users'))
      results.push(await seedUsers(db, identity, hash, users));
    if (wants(command, 'user-infos'))
      results.push(await seedUserInfos(db, identity, users));
    if (wants(command, 'admins')) {
      results.push(await seedAdmins(db, identity, hash, admins));
      results.push(await seedSuperAdmins(db, identity, admins));
    }

    for (const r of results) {
      console.log(
        `- ${r.table}: ${r.created} créés, ${r.skipped} déjà présents`,
      );
    }
    console.log(`Mot de passe de tous les comptes de seed : ${SEED_PASSWORD}`);
  } finally {
    await db.$disconnect();
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
