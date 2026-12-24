import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';

import { ToolError } from './cli.ts';
import {
  DETOX_CONFIGURATIONS,
  platformOf,
  startMetro,
  waitForMetro,
} from './metro.ts';

describe('platformOf', () => {
  it('accepte ios et android', () => {
    expect(platformOf('ios')).toBe('ios');
    expect(platformOf('android')).toBe('android');
  });

  it('refuse une plateforme absente ou inconnue, avec un exemple', () => {
    expect(() => platformOf(undefined)).toThrow(ToolError);
    expect(() => platformOf('login.test.ts')).toThrow('reçu : login.test.ts');
  });

  it('associe chaque plateforme à sa configuration Detox', () => {
    expect(DETOX_CONFIGURATIONS).toEqual({
      ios: 'ios.sim.debug',
      android: 'android.emu.debug',
    });
  });
});

describe('waitForMetro', () => {
  const sleep = vi.fn(async () => undefined);

  it('attend la réponse « packager-status:running » sur le port 8081', async () => {
    let calls = 0;
    const fetch = vi.fn(
      async () =>
        new Response(++calls < 2 ? 'starting' : 'packager-status:running'),
    );
    expect(await waitForMetro({ attempts: 5, delayMs: 1, sleep }, fetch)).toBe(
      true,
    );
    expect(fetch).toHaveBeenCalledWith('http://localhost:8081/status');
  });

  it('rend faux si Metro ne répond pas', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await waitForMetro({ attempts: 3, delayMs: 1, sleep }, fetch)).toBe(
      false,
    );
  });
});

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('startMetro', () => {
  it('journalise la sortie, puis arrête le processus et ses enfants', async () => {
    // Un parent qui lance un enfant puis attend : comme pnpm qui lance expo.
    const script = `
      const { spawn } = require('node:child_process');
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      console.log('enfant ' + child.pid);
      setInterval(() => {}, 1000);
    `;
    const metro = startMetro(tmpdir(), [process.execPath, '-e', script]);
    let log = '';
    for (let i = 0; i < 50 && !/enfant \d+/.test(log); i += 1) {
      await delay(50);
      log = metro.log();
    }
    const childPid = Number(/enfant (\d+)/.exec(log)?.[1]);
    expect(isAlive(childPid)).toBe(true);

    metro.stop();
    for (let i = 0; i < 50 && isAlive(childPid); i += 1) await delay(50);
    expect(isAlive(childPid)).toBe(false);
    expect(() => metro.log()).toThrow();
  });

  it('ne lève pas si Metro est déjà arrêté', () => {
    const metro = startMetro(tmpdir(), [process.execPath, '-e', '']);
    expect(() => {
      metro.stop();
      metro.stop();
    }).not.toThrow();
    expect(existsSync(tmpdir())).toBe(true);
  });
});
