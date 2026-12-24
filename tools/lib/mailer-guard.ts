import { ToolError } from './cli.ts';
import { exec as defaultExec, type Exec } from './exec.ts';
import { REPO_ROOT } from './paths.ts';

export interface MailerGuardOptions {
  exec?: Exec;
  /** Dossier du projet Compose (par défaut la racine du dépôt). */
  cwd?: string;
}

/** Valeur dans le conteneur en cours ; vide si elle ne peut pas être lue. */
async function readAdapter(
  service: string,
  exec: Exec,
  cwd: string,
): Promise<string> {
  const result = await exec.capture(
    'docker',
    ['compose', 'exec', '-T', service, 'printenv', 'MAILER_ADAPTER'],
    { cwd },
  );
  return result.code === 0 ? result.stdout.trim() : '';
}

function assertAdapter(service: string, adapter: string): void {
  if (adapter === '') {
    throw new ToolError(
      `Impossible de lire MAILER_ADAPTER dans le conteneur ${service} (service arrêté ?).`,
      `Les E2E envoient des mails : démarrer ${service} avant de relancer.`,
    );
  }
  if (adapter !== 'in-memory') {
    throw new ToolError(
      `${service} tourne avec MAILER_ADAPTER=${adapter} : les E2E enverraient de vrais mails.`,
      'Passer MAILER_ADAPTER=in-memory dans son .env, recréer le conteneur, puis relancer.',
    );
  }
}

/**
 * Garde-fou des lanceurs E2E : les tests déclenchent des mails (codes, liens),
 * qui ne doivent jamais partir pour de vrai. Lit `MAILER_ADAPTER` dans le
 * conteneur EN COURS du service Compose, pas dans le `.env` : un conteneur
 * démarré avant une modification garde l'ancienne valeur.
 */
export async function assertInMemoryMailer(
  service: string,
  options: MailerGuardOptions = {},
): Promise<void> {
  const exec = options.exec ?? defaultExec;
  const adapter = await readAdapter(service, exec, options.cwd ?? REPO_ROOT);
  assertAdapter(service, adapter);
  console.log(`✅ ${service} : MAILER_ADAPTER=in-memory`);
}
