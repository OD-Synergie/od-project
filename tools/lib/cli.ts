/**
 * Erreur prévue d'un outil (fichier manquant, garde-fou qui refuse…) : un
 * message et une consigne pour l'utilisateur, affichés sans pile d'appels.
 */
export class ToolError extends Error {
  readonly hint: string | undefined;

  constructor(message: string, hint?: string) {
    super(message);
    this.name = 'ToolError';
    this.hint = hint;
  }
}

const isInterruption = (error: unknown) =>
  error instanceof Error && error.name === 'AbortError';

/** Affiche l'erreur et rend le code de sortie : 130 pour une interruption (Ctrl+C), 1 sinon. */
export function report(error: unknown): number {
  if (isInterruption(error)) return 130;
  if (!(error instanceof ToolError)) {
    console.error(error);
    return 1;
  }
  console.error(`❌ ${error.message}`);
  if (error.hint) console.error(`   ${error.hint}`);
  return 1;
}

/**
 * Sortie lue par une commande qui s'arrête avant la fin (`… | head`) : on
 * s'arrête aussi, sans erreur, comme un script shell.
 */
export function stopOnClosedPipe(error: NodeJS.ErrnoException): void {
  if (error.code !== 'EPIPE') throw error;
  process.exit(0);
}

/**
 * Point d'entrée d'un outil : le code rendu par `main` devient le code de
 * sortie du processus (0 s'il ne rend rien) ; une erreur l'affiche et sort en 1,
 * une interruption sort en 130 sans rien afficher de plus.
 * `process.exitCode` plutôt que `process.exit()` : les nettoyages en cours
 * (bloc `finally`, sorties encore en attente) vont à leur terme.
 */
export async function runMain(
  main: () => Promise<number | void>,
): Promise<void> {
  process.stdout.on('error', stopOnClosedPipe);
  try {
    process.exitCode = (await main()) ?? 0;
  } catch (error) {
    process.exitCode = report(error);
  }
}
