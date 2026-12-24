// Lance les E2E Playwright contre le front web en mode PRODUCTION : build
// déterministe (rien n'est compilé à la volée), représentatif de la production,
// et seul mode où la CSP par zone est stricte (en dev elle est en Report-Only).
// C'est LA façon de lancer les E2E web.
//
// web-front passe en build de production et web-back est recréé le temps des
// tests (lib/e2e-web.ts), puis les deux reviennent en configuration de dev, y
// compris après un échec, un Ctrl+C ou la fermeture de l'interface.
//
// Usage (les arguments vont à Playwright) :
//   pnpm test:e2e:web                       # toute la suite
//   pnpm test:e2e:web tests/auth/login      # un sous-ensemble
//   pnpm test:e2e:web:ui                    # interface interactive (--ui)

import { join } from 'node:path';

import { runMain } from './lib/cli.ts';
import { requireEnvFile } from './lib/env-file.ts';
import { exec } from './lib/exec.ts';
import {
  restoreWebDev,
  startWebBackForE2e,
  startWebFrontProd,
} from './lib/e2e-web.ts';
import { interruptSignal } from './lib/interrupt.ts';
import { REPO_ROOT } from './lib/paths.ts';

/** Le front Next sert le domaine principal. */
const WEB_BASE_URL = 'https://mondomain.localhost';

const args = process.argv.slice(2);
const ui = args.includes('--ui');

function report(code: number): number {
  if (ui) console.log('✅ Session de l’interface terminée');
  else if (code === 0) console.log('✅ E2E web : OK');
  else console.log(`❌ E2E web : échecs (code ${code})`);
  return code;
}

await runMain(async () => {
  requireEnvFile({
    root: REPO_ROOT,
    file: 'playwright/.env',
    source: 'apps/web-back/.env',
    keys: ['ENCRYPTION_KEY', 'BLIND_INDEX_KEY'],
  });
  const signal = interruptSignal();
  try {
    await startWebFrontProd({ exec, signal });
    await startWebBackForE2e({ exec, signal });
    console.log(
      `🎭 Playwright contre ${WEB_BASE_URL}${ui ? ' (fermer la fenêtre pour terminer)' : ''}...`,
    );
    const code = await exec.run(
      'pnpm',
      ['exec', 'playwright', 'test', ...args],
      {
        cwd: join(REPO_ROOT, 'playwright'),
        env: { E2E_BASE_URL: WEB_BASE_URL },
      },
    );
    return signal.aborted ? 130 : report(code);
  } finally {
    await restoreWebDev(exec);
  }
});
