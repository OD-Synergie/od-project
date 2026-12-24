import { setTimeout as delay } from 'node:timers/promises';

import { ToolError } from './cli.ts';
import { requireEnvFile } from './env-file.ts';
import type { Exec } from './exec.ts';
import { REPO_ROOT } from './paths.ts';

/** Étapes communes au démarrage de la stack web et de la stack mobile. */

const inRepo = { cwd: REPO_ROOT };

/** `docker compose …` depuis la racine du dépôt, sortie affichée ; rend le code. */
export const compose = (exec: Exec, args: readonly string[]) =>
  exec.run('docker', ['compose', ...args], inRepo);

/** `docker compose …` sans rien afficher ; rend le code. */
export const composeQuiet = async (exec: Exec, args: readonly string[]) =>
  (await exec.capture('docker', ['compose', ...args], inRepo)).code;

/**
 * Arrête un service s'il tourne ; rend `false` s'il ne tournait pas. Le profil
 * `mobile` est activé pour que Compose connaisse aussi mobile-back.
 */
export async function stopServiceIfRunning(
  exec: Exec,
  service: string,
): Promise<boolean> {
  const running = await exec.capture(
    'docker',
    [
      'compose',
      '--profile',
      'mobile',
      'ps',
      '-q',
      '--status',
      'running',
      service,
    ],
    inRepo,
  );
  if (!running.stdout.trim()) return false;
  await composeQuiet(exec, ['--profile', 'mobile', 'stop', service]);
  return true;
}

/** Comme `compose`, mais arrête l'outil avec `message` si la commande échoue. */
export async function composeOrFail(
  exec: Exec,
  args: readonly string[],
  message: string,
): Promise<void> {
  if ((await compose(exec, args)) !== 0) throw new ToolError(message);
}

/** Docker répond-il ? (`docker info` peut échouer pour une simple question de droits.) */
export async function assertDockerRunning(exec: Exec): Promise<void> {
  if ((await exec.capture('docker', ['info'])).code === 0) return;
  if ((await exec.capture('docker', ['ps'])).code === 0) return;
  throw new ToolError(
    "Docker n'est pas lancé.",
    'Lancez Docker Desktop ou Rancher Desktop, puis relancez.',
  );
}

export interface DatabaseIdentity {
  user: string;
  database: string;
}

/**
 * Identifiants de la base de dev, lus dans `.env.db` (seul fichier que reçoit
 * le conteneur Postgres) ; arrête l'outil avec une consigne s'il manque.
 */
export function requireDatabaseEnv(root: string = REPO_ROOT): DatabaseIdentity {
  const values = requireEnvFile({
    root,
    file: '.env.db',
    source: 'apps/web-back/.env',
    keys: ['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB'],
  });
  return {
    user: values.get('POSTGRES_USER') ?? '',
    database: values.get('POSTGRES_DB') ?? '',
  };
}

/**
 * Compile les packages workspace et génère le client Prisma : les conteneurs
 * montent `packages/*` depuis l'hôte (rechargement à chaud) et importent leurs
 * `dist/`. Presque instantané quand rien n'a changé (cache Turborepo).
 */
export async function buildPackages(exec: Exec): Promise<void> {
  console.log('📦 Compilation des packages workspace...');
  const { code, stderr } = await exec.capture(
    'pnpm',
    ['build:packages'],
    inRepo,
  );
  if (code !== 0) {
    if (stderr.trim()) console.error(stderr.trim());
    throw new ToolError(
      'Échec de la compilation des packages.',
      'Relancer pnpm build:packages pour le détail (pnpm install a-t-il été lancé ?).',
    );
  }
  console.log('✅ Packages compilés\n');
}

export interface WaitOptions {
  attempts?: number;
  delayMs?: number;
  sleep?: (ms: number) => Promise<unknown>;
}

const isReady = async (exec: Exec, identity: DatabaseIdentity) =>
  (await composeQuiet(exec, [
    'exec',
    '-T',
    'db',
    'pg_isready',
    '-U',
    identity.user,
    '-d',
    identity.database,
  ])) === 0;

/** Attend que PostgreSQL accepte les connexions ; affiche ses journaux après le dernier essai. */
export async function waitForPostgres(
  exec: Exec,
  identity: DatabaseIdentity,
  options: WaitOptions = {},
): Promise<void> {
  const { attempts, delayMs, sleep } = {
    attempts: 30,
    delayMs: 1000,
    sleep: delay,
    ...options,
  };
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (await isReady(exec, identity)) return;
    console.log(`   Tentative ${attempt}/${attempts}...`);
    await sleep(delayMs);
  }
  await compose(exec, ['logs', 'db']);
  throw new ToolError("PostgreSQL n'a pas démarré à temps.");
}
