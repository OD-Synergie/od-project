// Démarre la stack web de développement : db, web-back, web-front, traefik.
// Vérifie d'abord Docker et `.env.db`, compile les packages, puis attend que la
// base accepte les connexions.
//
// Usage : pnpm start

import { runMain } from './lib/cli.ts';
import { exec } from './lib/exec.ts';
import {
  assertDockerRunning,
  buildPackages,
  compose,
  composeOrFail,
  requireDatabaseEnv,
  waitForPostgres,
} from './lib/stack.ts';

await runMain(async () => {
  console.log('🌐 Démarrage de la stack web...\n');
  await assertDockerRunning(exec);
  const identity = requireDatabaseEnv();
  await buildPackages(exec);

  console.log(
    '1️⃣ Démarrage des conteneurs (db, web-back, web-front, traefik)...',
  );
  await composeOrFail(
    exec,
    ['up', '-d'],
    'Erreur au démarrage des conteneurs (docker compose up).',
  );
  console.log('✅ Conteneurs démarrés\n');

  console.log('2️⃣ Attente de la base de données...');
  await waitForPostgres(exec, identity);
  console.log('✅ PostgreSQL est prêt\n');

  console.log('3️⃣ État des conteneurs :');
  await compose(exec, ['ps']);
  console.log(`
✅ Stack web prête
   Frontend : https://mondomain.localhost
   Backend  : https://mondomain.localhost/api
   Swagger  : https://mondomain.localhost/api/docs

   Journaux : docker compose logs -f`);
});
