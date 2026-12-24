import { ToolError } from './cli.ts';
import type { Exec } from './exec.ts';
import { pollUntil } from './interrupt.ts';
import { assertInMemoryMailer } from './mailer-guard.ts';
import { REPO_ROOT } from './paths.ts';
import { compose, composeQuiet } from './stack.ts';

/**
 * Bascule de la stack web le temps des E2E, puis retour à la configuration de
 * dev. L'override `docker-compose.e2e.yml` :
 *   - passe web-front en build de PRODUCTION (déterministe, CSP par zone
 *     stricte), sous un tag d'image distinct de l'image de dev ;
 *   - recrée web-back : limiteurs de débit en mémoire remis à zéro (deux
 *     passages rapprochés partagent les mêmes emails de test) et mails en
 *     mémoire (`MAILER_ADAPTER`), valeur revérifiée dans le conteneur recréé.
 */

const E2E_FILES = ['-f', 'docker-compose.yml', '-f', 'docker-compose.e2e.yml'];
const NEXT_READY = /Ready|Local:|started server on/i;
const WEB_BACK_READY = 'http://localhost:3000/api/health/ready';

export interface E2eDeps {
  exec: Exec;
  signal?: AbortSignal;
  fetch?: (url: string) => Promise<Response>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<unknown>;
}

async function lastLogLines(
  exec: Exec,
  service: string,
  lines: number,
): Promise<string> {
  const { stdout, stderr } = await exec.capture(
    'docker',
    ['compose', 'logs', '--no-log-prefix', '--tail', String(lines), service],
    { cwd: REPO_ROOT },
  );
  return stdout + stderr;
}

/** Construit et démarre web-front en production, puis attend le serveur Next. */
export async function startWebFrontProd(deps: E2eDeps): Promise<void> {
  console.log('🏗️  Build et démarrage de web-front en mode PRODUCTION...');
  const code = await compose(deps.exec, [
    ...E2E_FILES,
    'up',
    '-d',
    '--build',
    'web-front',
  ]);
  // Un Ctrl+C arrête aussi le build : c'est une interruption, pas un échec.
  deps.signal?.throwIfAborted();
  if (code !== 0)
    throw new ToolError('Échec du build ou du démarrage de web-front.');
  console.log('⏳ Attente du serveur Next (prod)...');
  const ready = await pollUntil(
    async () => NEXT_READY.test(await lastLogLines(deps.exec, 'web-front', 8)),
    { attempts: 60, delayMs: 2000, signal: deps.signal, sleep: deps.sleep },
  );
  if (!ready) {
    console.error(await lastLogLines(deps.exec, 'web-front', 20));
    throw new ToolError("Le serveur Next n'a pas démarré à temps.");
  }
  console.log('✅ Serveur prêt');
}

const answers = async (fetchFn: E2eDeps['fetch'], url: string) => {
  try {
    return (await (fetchFn ?? fetch)(url)).ok;
  } catch {
    return false;
  }
};

/** Recrée web-back avec l'override E2E, attend sa sonde, puis vérifie le mailer. */
export async function startWebBackForE2e(deps: E2eDeps): Promise<void> {
  console.log(
    '🔄 Recréation de web-back pour les E2E (limiteurs à zéro, inscription ouverte, mails en mémoire)...',
  );
  await composeQuiet(deps.exec, [
    ...E2E_FILES,
    'up',
    '-d',
    '--force-recreate',
    'web-back',
  ]);
  const ready = await pollUntil(() => answers(deps.fetch, WEB_BACK_READY), {
    attempts: 60,
    delayMs: 2000,
    signal: deps.signal,
    sleep: deps.sleep,
  });
  if (!ready) {
    console.error(await lastLogLines(deps.exec, 'web-back', 20));
    throw new ToolError("web-back n'est pas revenu à temps.");
  }
  await assertInMemoryMailer('web-back', { exec: deps.exec });
}

/**
 * Remet web-front et web-back en configuration de dev. L'image de dev est
 * intacte (le build E2E a son propre tag) : pas de rebuild. Les volumes anonymes
 * sont renouvelés pour que node_modules reparte de l'image de dev (un volume
 * périmé donne `next: not found`). Ne lève jamais : appelé dans un `finally`.
 */
export async function restoreWebDev(exec: Exec): Promise<void> {
  console.log(
    '↩️  Retour de web-front et web-back en configuration de dev (jusqu’à une minute)...',
  );
  const front = await composeQuiet(exec, RESTORE_FRONT);
  const back = await composeQuiet(exec, RESTORE_BACK);
  if (front === 0 && back === 0) {
    console.log('✅ web-front et web-back en configuration de dev');
    return;
  }
  console.error(
    '⚠️  Retour en dev incomplet. Relancer :\n' +
      `   docker compose ${RESTORE_FRONT.join(' ')}\n` +
      `   docker compose ${RESTORE_BACK.join(' ')}`,
  );
}

const RESTORE_FRONT = [
  'up',
  '-d',
  '--force-recreate',
  '--renew-anon-volumes',
  'web-front',
];
const RESTORE_BACK = ['up', '-d', '--force-recreate', 'web-back'];
