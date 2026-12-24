import { resolve } from 'node:path';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Charge les variables du backend (clés de chiffrement, flag de chiffrement)
 * sans écraser celles déjà présentes dans l'environnement. Lancé via pnpm, le
 * cwd est `packages/db-schema`.
 */
export function loadEnv(): void {
  try {
    process.loadEnvFile(resolve(process.cwd(), '../../apps/web-back/.env'));
  } catch {
    // Pas de .env (CI, variables déjà exportées) : on continue avec l'environnement.
  }
}

/**
 * URL de la base vue depuis la machine hôte. Le `.env` du backend pointe vers
 * l'hôte Docker `db`, qui n'existe pas hors du réseau compose : on le remplace
 * par `localhost` (le port 5432 est publié sur 127.0.0.1).
 */
export function resolveDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const raw = env.SEED_DATABASE_URL ?? env.DATABASE_URL;
  if (!raw) {
    throw new Error('DATABASE_URL (or SEED_DATABASE_URL) is required');
  }
  const url = new URL(raw);
  if (url.hostname === 'db') url.hostname = 'localhost';
  return url.toString();
}

/** Refuse de seeder autre chose qu'une base locale de développement. */
export function assertSafeTarget(
  databaseUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV=production');
  }
  const { hostname } = new URL(databaseUrl);
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error(
      `Refusing to seed a non-local database (host "${hostname}"). Dev databases only.`,
    );
  }
}
