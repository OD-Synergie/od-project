import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { fakeExec } from './fake-exec.ts';
import {
  adbPath,
  countBootedSimulators,
  killEmulators,
  runningEmulators,
  shutdownSimulators,
  stopMetro,
} from './mobile-env.ts';

const SIMCTL = `== Devices ==
-- iOS 26.4 --
    iPhone 17 Pro (1A2B) (Booted)
    iPad Air (3C4D) (Booted)
`;

const ADB = `List of devices attached
emulator-5554	device
R58N12345	device
emulator-5556	offline

`;

describe('countBootedSimulators', () => {
  it('compte les simulateurs démarrés', () => {
    expect(countBootedSimulators(SIMCTL)).toBe(2);
    expect(countBootedSimulators('== Devices ==\n')).toBe(0);
  });
});

describe('runningEmulators', () => {
  it('ne garde que les émulateurs, pas les appareils physiques', () => {
    expect(runningEmulators(ADB)).toEqual(['emulator-5554', 'emulator-5556']);
  });
});

describe('adbPath', () => {
  it('suit ANDROID_HOME quand il est défini', () => {
    expect(adbPath({ ANDROID_HOME: '/sdk' })).toBe(
      join('/sdk', 'platform-tools', 'adb'),
    );
  });

  it('prend l’emplacement d’Android Studio sinon', () => {
    expect(adbPath({})).toMatch(/Library\/Android\/sdk\/platform-tools\/adb$/);
  });
});

describe('stopMetro', () => {
  it('arrête les processus qui écoutent sur le port 8081', async () => {
    const exec = fakeExec(() => ({ stdout: '111\n222\n' }));
    const kill = vi.fn();
    expect(await stopMetro(exec, kill)).toEqual([111, 222]);
    expect(exec.lines()).toEqual(['lsof -nP -iTCP:8081 -sTCP:LISTEN -t']);
    expect(kill.mock.calls).toEqual([[111], [222]]);
  });

  it('ne tue rien quand Metro ne tourne pas', async () => {
    const kill = vi.fn();
    expect(await stopMetro(fakeExec(), kill)).toEqual([]);
    expect(kill).not.toHaveBeenCalled();
  });
});

describe('shutdownSimulators', () => {
  it('éteint tous les simulateurs quand au moins un est démarré', async () => {
    const exec = fakeExec((_command, args) =>
      args[1] === 'list' ? { stdout: SIMCTL } : 0,
    );
    expect(await shutdownSimulators(exec)).toBe(2);
    expect(exec.lines().at(-1)).toBe('xcrun simctl shutdown all');
  });

  it('ne fait rien sans simulateur démarré', async () => {
    const exec = fakeExec();
    expect(await shutdownSimulators(exec)).toBe(0);
    expect(exec.calls).toHaveLength(1);
  });

  it('rend null sans xcrun', async () => {
    expect(await shutdownSimulators(fakeExec(() => 127))).toBeNull();
  });
});

describe('killEmulators', () => {
  it('arrête chaque émulateur en cours', async () => {
    const exec = fakeExec((_command, args) =>
      args[0] === 'devices' ? { stdout: ADB } : 0,
    );
    expect(await killEmulators(exec, '/sdk/adb', () => true)).toEqual([
      'emulator-5554',
      'emulator-5556',
    ]);
    expect(exec.lines().slice(1)).toEqual([
      '/sdk/adb -s emulator-5554 emu kill',
      '/sdk/adb -s emulator-5556 emu kill',
    ]);
  });

  it('rend null quand adb est introuvable, sans rien lancer', async () => {
    const exec = fakeExec();
    expect(await killEmulators(exec, '/absent/adb', () => false)).toBeNull();
    expect(exec.calls).toHaveLength(0);
  });
});
