import {
  spawn,
  type ChildProcess,
  type StdioOptions,
} from 'node:child_process';
import { once } from 'node:events';
import { constants } from 'node:os';

export interface CommandOptions {
  cwd?: string;
  /** Ajouté à l'environnement du processus courant. */
  env?: Record<string, string>;
}

export interface Captured {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Lancement de commandes externes (docker, pnpm, adb…), toujours sans shell :
 * les arguments sont passés tels quels, sans expansion ni interprétation, y
 * compris ceux que l'utilisateur transmet à Playwright ou à Detox. Les
 * garde-fous reçoivent cette interface en paramètre, d'où leurs tests sans Docker.
 */
export interface Exec {
  /** Sortie affichée dans le terminal ; rend le code de sortie. */
  run(
    command: string,
    args: readonly string[],
    options?: CommandOptions,
  ): Promise<number>;
  /** Sortie récupérée sans être affichée. */
  capture(
    command: string,
    args: readonly string[],
    options?: CommandOptions,
  ): Promise<Captured>;
}

/**
 * Code de sortie façon shell : 126 si le lancement est refusé (droits), 127 si
 * la commande est introuvable, 128 + n si le processus est tué par le signal n.
 */
function exitCode(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  return 128 + (signal ? constants.signals[signal] : 0);
}

function start(
  command: string,
  args: readonly string[],
  options: CommandOptions,
  stdio: StdioOptions,
): ChildProcess {
  return spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio,
  });
}

/** Attend la fin du processus ; une commande introuvable (`error`) rend 127. */
async function finished(
  child: ChildProcess,
  onError: (message: string) => void,
): Promise<number> {
  try {
    const [code, signal] = (await once(child, 'close')) as [
      number | null,
      NodeJS.Signals | null,
    ];
    return exitCode(code, signal);
  } catch (error) {
    onError(messageOf(error));
    return 127;
  }
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

interface Launch {
  options: CommandOptions;
  stdio: StdioOptions;
  onError: (message: string) => void;
  /** Branché sur le processus avant d'attendre sa fin (lecture des sorties). */
  attach?: (child: ChildProcess) => void;
}

/**
 * Lance la commande et attend sa fin. `spawn` peut refuser tout de suite, par
 * une exception et non par un événement (binaire non exécutable, bac à sable) :
 * code 126, comme le shell.
 */
async function launch(
  command: string,
  args: readonly string[],
  settings: Launch,
): Promise<number> {
  let child: ChildProcess;
  try {
    child = start(command, args, settings.options, settings.stdio);
  } catch (error) {
    settings.onError(messageOf(error));
    return 126;
  }
  settings.attach?.(child);
  return finished(child, settings.onError);
}

export const exec: Exec = {
  async run(command, args, options = {}) {
    return launch(command, args, {
      options,
      stdio: 'inherit',
      onError: (message) => console.error(`❌ ${command} : ${message}`),
    });
  },

  async capture(command, args, options = {}) {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = await launch(command, args, {
      options,
      stdio: ['ignore', 'pipe', 'pipe'],
      onError: (message) => stderr.push(message),
      attach: (child) => {
        child.stdout?.on('data', (chunk: Buffer) => stdout.push(String(chunk)));
        child.stderr?.on('data', (chunk: Buffer) => stderr.push(String(chunk)));
      },
    });
    return { code, stdout: stdout.join(''), stderr: stderr.join('') };
  },
};
