// Vérifie qu'une instance déployée répond : sondes de l'API (santé, base de
// données, liveness) puis page d'accueil du front. S'arrête à la première
// sonde en échec, avec un code de sortie 1 (utilisable par une tâche planifiée
// ou un outil de surveillance). Se lance depuis un poste, pas sur le serveur.
//
// Usage :
//   node tools/health-check.ts https://mondomaine.com
//   node tools/health-check.ts https://preprod.mondomaine.com

import { styleText } from 'node:util';

import { runMain } from './lib/cli.ts';
import { baseUrlOf, probe, PROBES } from './lib/health-check.ts';

const TIMEOUT_MS = 5000;

await runMain(async () => {
  const baseUrl = baseUrlOf(process.argv[2]);
  console.log(`🔍 Vérification de l'état de l'application\nURL : ${baseUrl}\n`);
  for (const [index, check] of PROBES.entries()) {
    console.log(`${index + 1}. ${check.label} (${check.path})...`);
    const { status, body } = await probe(`${baseUrl}${check.path}`, TIMEOUT_MS);
    if (status !== 200) {
      console.log(styleText('red', `✗ ${check.failure} (HTTP ${status})`));
      return 1;
    }
    console.log(styleText('green', `✓ ${check.ok}`));
    if (check.showBody) console.log(`  Réponse : ${body}`);
  }
  console.log(styleText('green', '\n✅ Tous les health checks ont réussi.'));
});
