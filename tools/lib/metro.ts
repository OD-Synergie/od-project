import { spawn } from 'node:child_process';
import {
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ToolError } from './cli.ts';
import { pollUntil, type Polling } from './interrupt.ts';
import { METRO_PORT } from './mobile-env.ts';

/** Configurations Detox de `apps/mobile-front/.detoxrc.js`. */
export const DETOX_CONFIGURATIONS = {
  ios: 'ios.sim.debug',
  android: 'android.emu.debug',
} as const;

export type Platform = keyof typeof DETOX_CONFIGURATIONS;

/** Plateforme demandée en premier argument ; arrête l'outil sinon. */
export function platformOf(arg: string | undefined): Platform {
  if (arg === 'ios' || arg === 'android') return arg;
  throw new ToolError(
    `Plateforme attendue en premier argument : ios ou android (reçu : ${arg ?? 'rien'}).`,
    'Exemple : node tools/test-e2e-mobile.ts ios login.test.ts',
  );
}

export interface Metro {
  /** Journal de Metro, à afficher s'il ne démarre pas. */
  log(): string;
  /** Arrête Metro et tout ce qu'il a lancé ; supprime son journal. Ne lève jamais. */
  stop(): void;
}

function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    // Déjà arrêté.
  }
}

export const METRO_COMMAND: readonly string[] = [
  'pnpm',
  'exec',
  'expo',
  'start',
  '--port',
  String(METRO_PORT),
];

function spawnDetached(command: readonly string[], cwd: string, fd: number) {
  const [program = '', ...args] = command;
  try {
    return spawn(program, args, {
      cwd,
      detached: true,
      stdio: ['ignore', fd, fd],
    });
  } catch (error) {
    throw new ToolError(
      `Impossible de lancer Metro : ${(error as Error).message}`,
    );
  }
}

/**
 * Démarre Metro en arrière-plan, dans son propre groupe de processus : le
 * Ctrl+C du terminal ne l'atteint pas, et `stop` l'arrête avec tous ses
 * sous-processus. Journal dans un dossier temporaire privé.
 */
export function startMetro(
  cwd: string,
  command: readonly string[] = METRO_COMMAND,
): Metro {
  const dir = mkdtempSync(join(tmpdir(), 'metro-e2e-'));
  const logFile = join(dir, 'metro.log');
  const fd = openSync(logFile, 'w');
  const child = spawnDetached(command, cwd, fd);
  closeSync(fd);
  // Une erreur de lancement asynchrone se verra dans l'attente de Metro.
  child.on('error', () => undefined);
  // Ne retient pas Node : `stop` l'arrête de toute façon.
  child.unref();
  return {
    log: () => readFileSync(logFile, 'utf8'),
    stop: () => {
      killGroup(child.pid);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const metroRunning = async (fetchFn: (url: string) => Promise<Response>) => {
  try {
    const response = await fetchFn(`http://localhost:${METRO_PORT}/status`);
    return (await response.text()).includes('packager-status:running');
  } catch {
    return false;
  }
};

/** Attend que Metro réponde sur son port. */
export function waitForMetro(
  polling: Polling,
  fetchFn: (url: string) => Promise<Response> = fetch,
): Promise<boolean> {
  return pollUntil(() => metroRunning(fetchFn), polling);
}
