import {
  createEncryption,
  encryptionOptionsFromEnv,
} from '@od-project/encryption';
import { createClient } from './lib/client';
import { assertSafeTarget, loadEnv, resolveDatabaseUrl } from './lib/env';
import { CODE_EVENT_TYPES, findLatestCode } from './lib/last-code';

/**
 * Dernier code à 6 chiffres envoyé par mail à une adresse (second facteur,
 * vérification d'email, récupération de connexion, réinitialisation,
 * invitation admin), lu dans l'outbox de la base de DEV.
 *
 * En dev, le mailer est `in-memory` : aucun mail ne part. Ce script remplace
 * la boîte mail pour se connecter avec les comptes de seed (les ADMIN sont
 * toujours soumis au second facteur).
 *
 * Usage : pnpm dev:last-code admin1@seed.test
 * Mêmes garde-fous que le seed : refuse NODE_ENV=production et toute base non
 * locale.
 */
async function main(email: string | undefined): Promise<void> {
  if (!email) throw new Error('Usage: pnpm dev:last-code <email>');
  loadEnv();
  const databaseUrl = resolveDatabaseUrl();
  assertSafeTarget(databaseUrl);

  const encryption = createEncryption(encryptionOptionsFromEnv());
  const decode = (payload: unknown): unknown => {
    const enc = (payload as { __enc?: unknown } | null)?.__enc;
    return typeof enc === 'string'
      ? JSON.parse(encryption.decrypt(enc))
      : payload;
  };

  const db = createClient(databaseUrl);
  try {
    const events = await db.outbox.findMany({
      where: { eventType: { in: [...CODE_EVENT_TYPES] } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { eventType: true, createdAt: true, payload: true },
    });
    const found = findLatestCode(events, email, decode);
    if (!found) {
      console.log(`Aucun code récent pour ${email}.`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `${found.code}  (${found.eventType}, ${found.createdAt.toLocaleTimeString('fr-FR')})`,
    );
  } finally {
    await db.$disconnect();
  }
}

main(process.argv[2]).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
