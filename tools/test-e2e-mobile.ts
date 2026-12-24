// Lance les E2E Detox sur iOS ou Android. En build Debug, l'app ne contient pas
// son bundle JavaScript et le demande à Metro au démarrage (sans Metro : écran
// rouge « No script URL ») : l'outil démarre Metro, attend qu'il réponde, lance
// Detox, puis arrête Metro dans tous les cas (échec, Ctrl+C compris).
//
// Detox démarre lui-même le simulateur ou l'émulateur (.detoxrc.js). Sur
// Android, le renvoi des ports 8081 et 3001 de l'émulateur vers cette machine
// (`adb reverse`) est posé par les tests eux-mêmes, une fois l'émulateur
// attaché (setupAndroidPortForwarding, mobile-front-e2e/helpers/network.ts).
//
// Usage (les arguments suivant la plateforme vont à Detox) :
//   pnpm test:e2e:ios
//   pnpm test:e2e:android login.test.ts

import { join } from 'node:path';

import { runMain, ToolError } from './lib/cli.ts';
import { requireEnvFile } from './lib/env-file.ts';
import { exec } from './lib/exec.ts';
import { interruptSignal } from './lib/interrupt.ts';
import { assertInMemoryMailer } from './lib/mailer-guard.ts';
import {
  DETOX_CONFIGURATIONS,
  platformOf,
  startMetro,
  waitForMetro,
  type Metro,
} from './lib/metro.ts';
import { REPO_ROOT } from './lib/paths.ts';

const MOBILE_FRONT = join(REPO_ROOT, 'apps', 'mobile-front');

async function metroReady(metro: Metro, signal: AbortSignal): Promise<void> {
  console.log('⏳ Attente de Metro...');
  if (await waitForMetro({ attempts: 30, delayMs: 1000, signal })) {
    console.log('✅ Metro prêt');
    return;
  }
  console.error(`--- Journal de Metro ---\n${metro.log()}`);
  throw new ToolError("Metro n'a pas démarré à temps sur le port 8081.");
}

await runMain(async () => {
  const [platformArg, ...detoxArgs] = process.argv.slice(2);
  const platform = platformOf(platformArg);
  requireEnvFile({
    root: REPO_ROOT,
    file: 'mobile-front-e2e/.env',
    source: 'apps/mobile-back/.env',
    keys: ['ENCRYPTION_KEY', 'BLIND_INDEX_KEY'],
  });
  // Les tests déclenchent des mails (codes) : jamais de vrai envoi.
  await assertInMemoryMailer('mobile-back');

  const signal = interruptSignal();
  console.log('🚀 Démarrage de Metro sur le port 8081...');
  const metro = startMetro(MOBILE_FRONT);
  try {
    await metroReady(metro, signal);
    console.log(`🧪 Lancement de Detox (${platform})...`);
    const code = await exec.run(
      'pnpm',
      [
        'exec',
        'detox',
        'test',
        '-c',
        DETOX_CONFIGURATIONS[platform],
        ...detoxArgs,
      ],
      { cwd: MOBILE_FRONT },
    );
    return signal.aborted ? 130 : code;
  } finally {
    console.log('🛑 Arrêt de Metro...');
    metro.stop();
  }
});
