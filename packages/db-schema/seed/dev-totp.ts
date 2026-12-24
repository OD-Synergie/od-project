import {
  createEncryption,
  encryptionOptionsFromEnv,
} from '@od-project/encryption';
import { createClient } from './lib/client';
import { assertSafeTarget, loadEnv, resolveDatabaseUrl } from './lib/env';
import { devTotpCode } from './lib/totp';

/**
 * Code courant de l'application d'authentification d'un compte de la base de
 * DEV (les super admins de seed, admin1 et admin2, ont un TOTP pré-activé) :
 * remplace le téléphone pour se connecter.
 *
 * Usage : pnpm dev:totp admin1@seed.test
 * Mêmes garde-fous que le seed : refuse NODE_ENV=production et toute base non
 * locale.
 */
async function main(email: string | undefined): Promise<void> {
  if (!email) throw new Error('Usage: pnpm dev:totp <email>');
  loadEnv();
  const databaseUrl = resolveDatabaseUrl();
  assertSafeTarget(databaseUrl);

  const cipher = createEncryption(encryptionOptionsFromEnv());
  const indexer = createEncryption(encryptionOptionsFromEnv(process.env, true));
  const db = createClient(databaseUrl);
  try {
    const user = await db.user.findUnique({
      where: { emailHash: indexer.blindIndex(email) },
      select: { totpCredential: true },
    });
    const credential = user?.totpCredential;
    if (!credential?.confirmedAt) {
      console.log(
        `Pas d'application d'authentification activée pour ${email}.`,
      );
      process.exitCode = 1;
      return;
    }
    const found = devTotpCode(
      cipher.decrypt(credential.secret),
      credential.lastUsedStep,
    );
    if (!found) {
      console.log(
        'Codes courant et suivant déjà utilisés : relancez dans 30 s.',
      );
      process.exitCode = 1;
      return;
    }
    const note = found.nextStep ? ', code du pas suivant' : '';
    console.log(`${found.code}  (valable ${found.validForSeconds} s${note})`);
  } finally {
    await db.$disconnect();
  }
}

main(process.argv[2]).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
