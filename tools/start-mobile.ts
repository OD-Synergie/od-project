// Démarre le mobile-back de développement, sans la stack web : db, migrations
// Prisma par un conteneur web-back ponctuel (web-back est seul propriétaire
// des migrations, inutile de le laisser tourner), puis mobile-back (profil
// Compose `mobile`).
//
// Usage : pnpm start:mobile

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
  console.log('📱 Démarrage du mobile-back...\n');
  await assertDockerRunning(exec);
  const identity = requireDatabaseEnv();
  await buildPackages(exec);

  console.log('1️⃣ Démarrage de la base de données...');
  await composeOrFail(
    exec,
    ['up', '-d', 'db'],
    'Erreur au démarrage de la base.',
  );

  console.log('2️⃣ Attente de PostgreSQL...');
  await waitForPostgres(exec, identity);
  console.log('✅ PostgreSQL prêt\n');

  console.log('3️⃣ Application des migrations Prisma (web-back ponctuel)...');
  await composeOrFail(
    exec,
    ['run', '--rm', 'web-back', 'pnpm', 'exec', 'prisma', 'migrate', 'deploy'],
    "Erreur à l'application des migrations.",
  );
  console.log('✅ Migrations appliquées\n');

  console.log('4️⃣ Démarrage du mobile-back...');
  await composeOrFail(
    exec,
    ['--profile', 'mobile', 'up', '-d', 'mobile-back'],
    'Erreur au démarrage du mobile-back.',
  );

  console.log('\n5️⃣ État des conteneurs :');
  await compose(exec, ['ps']);
  console.log(`
✅ Stack mobile prête
   API     : http://localhost:3001/api
   Swagger : http://localhost:3001/api/docs

   URL de base de l'API pour le client mobile :
   - simulateur iOS            : http://localhost:3001
   - émulateur Android         : http://10.0.2.2:3001
   - appareil physique (Wi-Fi) : http://<IP-LAN-de-cette-machine>:3001

   Journaux : docker compose logs -f mobile-back`);
});
