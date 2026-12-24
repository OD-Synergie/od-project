import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import type { Exec } from './exec.ts';
import { processesOnPort } from './ports.ts';

/** Port de Metro (bundler React Native). */
export const METRO_PORT = 8081;

/** Lignes `… (Booted)` de `xcrun simctl list devices booted`. */
export function countBootedSimulators(output: string): number {
  return output.split('\n').filter((line) => line.includes('(Booted)')).length;
}

/** Émulateurs listés par `adb devices` (`emulator-5554	device`). */
export function runningEmulators(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.split(/\s+/)[0] ?? '')
    .filter((serial) => serial.startsWith('emulator-'));
}

/** Chemin d'adb : `ANDROID_HOME`, sinon l'emplacement par défaut d'Android Studio sur macOS. */
export function adbPath(env: NodeJS.ProcessEnv = process.env): string {
  const sdk = env.ANDROID_HOME ?? join(homedir(), 'Library', 'Android', 'sdk');
  return join(sdk, 'platform-tools', 'adb');
}

export type Kill = (pid: number) => void;

const defaultKill: Kill = (pid) => process.kill(pid);

/** Arrête les processus qui écoutent sur le port de Metro ; rend leurs identifiants. */
export async function stopMetro(
  exec: Exec,
  kill: Kill = defaultKill,
): Promise<number[]> {
  const pids = await processesOnPort(METRO_PORT, exec);
  for (const pid of pids) kill(pid);
  return pids;
}

/** Éteint les simulateurs iOS démarrés ; `null` si xcrun est absent (pas de Xcode). */
export async function shutdownSimulators(exec: Exec): Promise<number | null> {
  const list = await exec.capture('xcrun', [
    'simctl',
    'list',
    'devices',
    'booted',
  ]);
  if (list.code !== 0) return null;
  const booted = countBootedSimulators(list.stdout);
  if (booted > 0) await exec.capture('xcrun', ['simctl', 'shutdown', 'all']);
  return booted;
}

/** Arrête les émulateurs Android en cours ; `null` si adb est introuvable. */
export async function killEmulators(
  exec: Exec,
  adb: string = adbPath(),
  exists: (path: string) => boolean = existsSync,
): Promise<string[] | null> {
  return exists(adb) ? killAll(exec, adb) : null;
}

async function killAll(exec: Exec, adb: string): Promise<string[]> {
  const devices = await exec.capture(adb, ['devices']);
  const serials = runningEmulators(devices.stdout);
  for (const serial of serials) {
    await exec.capture(adb, ['-s', serial, 'emu', 'kill']);
  }
  return serials;
}
