import { PrismaClient } from '@od-project/db-schema';
import {
  createEncryption,
  encryptionOptionsFromEnv,
  DEFAULT_KEY_VERSION,
} from '@od-project/encryption';
import { PrismaPg } from '@prisma/adapter-pg';
import { runReencryption, type TargetResult } from './reencrypt';

function parseBatchSize(argv: string[]): number | undefined {
  const raw = argv.find((a) => a.startsWith('--batch-size='))?.split('=')[1];
  if (raw === undefined) return undefined;
  const value = Number(raw);
  assertPositiveInteger(value);
  return value;
}

function assertPositiveInteger(value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error('--batch-size must be a positive integer');
  }
}

/**
 * Même connexion que l'app (lancé dans le conteneur web-back) : en production,
 * DATABASE_URL y est le rôle restreint, qui suffit (le rechiffrement ne fait
 * que des UPDATE conditionnels).
 */
function createDb(): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
    }),
  });
}

function reportLine(r: TargetResult, verb: string): string {
  const skipped =
    r.conflicts > 0 ? ` (${r.conflicts} modified meanwhile, skipped)` : '';
  return `- ${r.target}: ${r.reencrypted} ${verb} / ${r.scanned} scanned${skipped}`;
}

function printReport(results: TargetResult[], dryRun: boolean): void {
  const verb = dryRun ? 'to re-encrypt' : 're-encrypted';
  for (const r of results) console.log(reportLine(r, verb));
  if (results.some((r) => r.conflicts > 0)) {
    console.log(
      'Some rows changed during the run and were left as is: run the command again until none remain.',
    );
  }
}

async function main(argv: string[]): Promise<void> {
  if (process.env.ENABLE_DATA_ENCRYPTION !== 'true') {
    console.log('ENABLE_DATA_ENCRYPTION is not "true": nothing to re-encrypt.');
    return;
  }
  const options = encryptionOptionsFromEnv(process.env, true);
  const currentVersion = options.keyVersion ?? DEFAULT_KEY_VERSION;
  const dryRun = argv.includes('--dry-run');

  console.log(`Re-encrypting to key version v${currentVersion}...`);
  const db = createDb();
  try {
    const results = await runReencryption(db, createEncryption(options), {
      currentVersion,
      batchSize: parseBatchSize(argv),
      dryRun,
    });
    printReport(results, dryRun);
  } finally {
    await db.$disconnect();
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
