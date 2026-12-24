import type { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

/** Partie de `process` utilisée ici (remplaçable dans les tests). */
interface SignalSource extends Pick<EventEmitter, 'on'> {
  exit(code: number): never;
}

/**
 * Délai pendant lequel une interruption répétée est un doublon du premier
 * Ctrl+C : lancé par `pnpm <commande>`, l'outil reçoit le SIGINT du terminal
 * puis celui que pnpm relaie, à une milliseconde d'écart.
 */
export const REPEAT_GRACE_MS = 1000;

/**
 * Interruption (Ctrl+C, SIGTERM) d'un outil qui doit remettre l'environnement
 * en état avant de sortir. Par défaut, Node s'arrête sur-le-champ, sans
 * exécuter les blocs `finally`. Ici, la première interruption déclenche le
 * signal rendu : les attentes en cours s'arrêtent, la commande lancée au
 * premier plan reçoit elle-même le Ctrl+C du terminal, et le `finally` remet
 * en état. Les doublons qui suivent de près sont ignorés ; un nouveau Ctrl+C
 * plus tard sort immédiatement (code 130), sans attendre la remise en état.
 */
export function interruptSignal(
  source: SignalSource = process,
  now: () => number = Date.now,
): AbortSignal {
  const controller = new AbortController();
  let firstAt = 0;
  const onSignal = () => {
    if (!controller.signal.aborted) {
      firstAt = now();
      console.error('\n⏹  Interruption : remise en état avant de sortir…');
      controller.abort();
      return;
    }
    if (now() - firstAt >= REPEAT_GRACE_MS) source.exit(130);
  };
  source.on('SIGINT', onSignal);
  source.on('SIGTERM', onSignal);
  return controller.signal;
}

export interface Polling {
  attempts: number;
  delayMs: number;
  /** Arrête l'attente à la première interruption. */
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<unknown>;
}

const abortableDelay = (ms: number, signal?: AbortSignal) =>
  delay(ms, undefined, { signal });

const stopIfAborted = (signal: AbortSignal | undefined) =>
  signal?.throwIfAborted();

/**
 * Répète `check` jusqu'à ce qu'il réussisse ; rend `false` après le dernier
 * essai. Une interruption rejette avec l'erreur d'abandon.
 */
export async function pollUntil(
  check: () => Promise<boolean>,
  polling: Polling,
): Promise<boolean> {
  const sleep = polling.sleep ?? abortableDelay;
  for (let attempt = 1; attempt <= polling.attempts; attempt += 1) {
    stopIfAborted(polling.signal);
    if (await check()) return true;
    await sleep(polling.delayMs, polling.signal);
  }
  return false;
}
