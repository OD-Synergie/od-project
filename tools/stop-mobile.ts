// Arrête tout l'environnement mobile : conteneur mobile-back, Metro, simulateurs
// iOS et émulateurs Android (démarrés par Detox), et le conteneur db.
//
// La base est partagée avec le web : si la stack web tourne, ses conteneurs
// (web-back, web-front, traefik) restent en place, mais sans base. Pour tout
// arrêter : pnpm stop ; pour relancer le web : pnpm start.
//
// Usage : pnpm stop:mobile

import { runMain } from './lib/cli.ts';
import { exec } from './lib/exec.ts';
import {
  killEmulators,
  shutdownSimulators,
  stopMetro,
} from './lib/mobile-env.ts';
import { stopServiceIfRunning } from './lib/stack.ts';

const NOT_RUNNING = '   (pas en cours)';

async function stopService(service: string): Promise<void> {
  const stopped = await stopServiceIfRunning(exec, service);
  console.log(stopped ? `   ✅ ${service} arrêté` : NOT_RUNNING);
}

async function stopMetroStep(): Promise<void> {
  const pids = await stopMetro(exec);
  if (pids.length === 0) return console.log(NOT_RUNNING);
  console.log(`   ✅ Metro arrêté (PID ${pids.join(' ')})`);
}

async function simulatorsStep(): Promise<void> {
  const booted = await shutdownSimulators(exec);
  if (booted === null) return console.log('   (xcrun absent, étape ignorée)');
  if (booted === 0) return console.log('   (aucun simulateur démarré)');
  console.log(`   ✅ ${booted} simulateur(s) éteint(s)`);
}

async function emulatorsStep(): Promise<void> {
  const serials = await killEmulators(exec);
  if (serials === null)
    return console.log('   (adb introuvable, étape ignorée)');
  if (serials.length === 0) return console.log('   (aucun émulateur en cours)');
  console.log(`   ✅ ${serials.join(', ')} arrêté(s)`);
}

await runMain(async () => {
  console.log("🛑 Arrêt de l'environnement mobile...\n");
  console.log('1️⃣ Conteneur mobile-back...');
  await stopService('mobile-back');
  console.log('2️⃣ Metro...');
  await stopMetroStep();
  console.log('3️⃣ Simulateurs iOS...');
  await simulatorsStep();
  console.log('4️⃣ Émulateurs Android...');
  await emulatorsStep();
  console.log('5️⃣ Conteneur db...');
  await stopService('db');
  console.log(`
✅ Environnement mobile arrêté.
   Si le web tourne (web-back, web-front, traefik), ses conteneurs restent en place.
   Pour relancer le web : pnpm start.`);
});
