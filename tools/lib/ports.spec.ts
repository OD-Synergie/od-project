import { describe, expect, it, vi } from 'vitest';

import type { Captured, Exec } from './exec.ts';
import {
  describeProcess,
  parsePids,
  processesOnPort,
  STACK_PORTS,
} from './ports.ts';

function fakeExec(stdout: string): Exec {
  return {
    run: vi.fn(async () => 0),
    capture: vi.fn(async (): Promise<Captured> => ({
      code: 0,
      stdout,
      stderr: '',
    })),
  };
}

describe('parsePids', () => {
  it('lit un identifiant par ligne et ignore le reste', () => {
    expect(parsePids('123\n 456 \n\nabc\n0\n')).toEqual([123, 456]);
  });
});

describe('processesOnPort', () => {
  it('ne cherche que les processus en écoute sur le port, pas les connexions sortantes', async () => {
    const exec = fakeExec('321\n');
    expect(await processesOnPort(5432, exec)).toEqual([321]);
    expect(exec.capture).toHaveBeenCalledWith('lsof', [
      '-nP',
      '-iTCP:5432',
      '-sTCP:LISTEN',
      '-t',
    ]);
  });

  it('rend une liste vide pour un port libre', async () => {
    expect(await processesOnPort(3000, fakeExec(''))).toEqual([]);
  });
});

describe('describeProcess', () => {
  it('rend la ligne de ps sans en-tête', async () => {
    const exec = fakeExec('  321 node node dist/main.js\n');
    expect(await describeProcess(321, exec)).toBe('321 node node dist/main.js');
    expect(exec.capture).toHaveBeenCalledWith('ps', [
      '-p',
      '321',
      '-o',
      'pid=,comm=,args=',
    ]);
  });
});

describe('STACK_PORTS', () => {
  it('couvre les ports de la stack de développement', () => {
    expect(STACK_PORTS.map((entry) => entry.port)).toEqual([
      3000, 3001, 5432, 80, 443, 8180, 8081,
    ]);
  });
});
