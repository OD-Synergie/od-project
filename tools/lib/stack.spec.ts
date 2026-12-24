import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolError } from './cli.ts';
import { fakeExec } from './fake-exec.ts';
import { REPO_ROOT } from './paths.ts';
import {
  assertDockerRunning,
  buildPackages,
  composeOrFail,
  requireDatabaseEnv,
  stopServiceIfRunning,
  waitForPostgres,
} from './stack.ts';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('assertDockerRunning', () => {
  it('accepte un Docker qui répond à docker info', async () => {
    const exec = fakeExec();
    await assertDockerRunning(exec);
    expect(exec.lines()).toEqual(['docker info']);
  });

  it('se rabat sur docker ps quand docker info échoue', async () => {
    const exec = fakeExec((_command, args) => (args[0] === 'info' ? 1 : 0));
    await assertDockerRunning(exec);
    expect(exec.lines()).toEqual(['docker info', 'docker ps']);
  });

  it('arrête l’outil quand Docker ne répond pas', async () => {
    await expect(assertDockerRunning(fakeExec(() => 1))).rejects.toThrow(
      "Docker n'est pas lancé.",
    );
  });
});

describe('requireDatabaseEnv', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'tools-stack-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('rend l’utilisateur et la base de .env.db', () => {
    writeFileSync(
      join(root, '.env.db'),
      'POSTGRES_USER=app\nPOSTGRES_PASSWORD=secret\nPOSTGRES_DB=appdb\n',
    );
    expect(requireDatabaseEnv(root)).toEqual({
      user: 'app',
      database: 'appdb',
    });
  });

  it('exige aussi le mot de passe', () => {
    writeFileSync(
      join(root, '.env.db'),
      'POSTGRES_USER=app\nPOSTGRES_DB=appdb\n',
    );
    expect(() => requireDatabaseEnv(root)).toThrow(
      'POSTGRES_PASSWORD absent ou vide',
    );
  });

  it('donne la commande pour créer .env.db quand il manque', () => {
    expect(() => requireDatabaseEnv(root)).toThrow('.env.db manquant.');
  });
});

describe('buildPackages', () => {
  it('compile depuis la racine du dépôt', async () => {
    const exec = fakeExec();
    await buildPackages(exec);
    expect(exec.calls[0]).toEqual({
      command: 'pnpm',
      args: ['build:packages'],
      options: { cwd: REPO_ROOT },
    });
  });

  it('arrête l’outil et affiche l’erreur de compilation', async () => {
    const exec = fakeExec(() => ({
      code: 2,
      stderr: 'TS2307: module introuvable',
    }));
    await expect(buildPackages(exec)).rejects.toBeInstanceOf(ToolError);
    expect(console.error).toHaveBeenCalledWith('TS2307: module introuvable');
  });
});

describe('composeOrFail', () => {
  it('lance docker compose depuis la racine du dépôt', async () => {
    const exec = fakeExec();
    await composeOrFail(exec, ['up', '-d'], 'échec');
    expect(exec.calls[0]).toEqual({
      command: 'docker',
      args: ['compose', 'up', '-d'],
      options: { cwd: REPO_ROOT },
    });
  });

  it('arrête l’outil avec le message donné', async () => {
    await expect(
      composeOrFail(
        fakeExec(() => 1),
        ['up'],
        'Erreur X',
      ),
    ).rejects.toThrow('Erreur X');
  });
});

describe('waitForPostgres', () => {
  const identity = { user: 'app', database: 'appdb' };
  const sleep = vi.fn(async () => undefined);

  it('interroge pg_isready avec les identifiants de .env.db jusqu’à ce que la base réponde', async () => {
    let calls = 0;
    const exec = fakeExec(() => (++calls < 3 ? 1 : 0));
    await waitForPostgres(exec, identity, { sleep });
    expect(exec.lines()).toEqual(
      Array(3).fill('docker compose exec -T db pg_isready -U app -d appdb'),
    );
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('affiche les journaux de la base et arrête l’outil après le dernier essai', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('pg_isready') ? 1 : 0,
    );
    await expect(
      waitForPostgres(exec, identity, { attempts: 2, sleep }),
    ).rejects.toThrow("PostgreSQL n'a pas démarré à temps.");
    expect(exec.lines().at(-1)).toBe('docker compose logs db');
  });
});

describe('stopServiceIfRunning', () => {
  it('arrête un service en cours, profil mobile activé', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('ps') ? { stdout: 'abc123\n' } : 0,
    );
    expect(await stopServiceIfRunning(exec, 'mobile-back')).toBe(true);
    expect(exec.lines()).toEqual([
      'docker compose --profile mobile ps -q --status running mobile-back',
      'docker compose --profile mobile stop mobile-back',
    ]);
  });

  it('ne fait rien pour un service arrêté', async () => {
    const exec = fakeExec();
    expect(await stopServiceIfRunning(exec, 'db')).toBe(false);
    expect(exec.calls).toHaveLength(1);
  });
});
