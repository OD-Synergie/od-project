import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToolError } from './cli.ts';
import {
  restoreWebDev,
  startWebBackForE2e,
  startWebFrontProd,
} from './e2e-web.ts';
import { fakeExec } from './fake-exec.ts';

const sleep = vi.fn(async () => undefined);
const E2E = 'docker compose -f docker-compose.yml -f docker-compose.e2e.yml';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('startWebFrontProd', () => {
  it('construit web-front avec l’override E2E puis attend le serveur Next', async () => {
    let polls = 0;
    const exec = fakeExec((_command, args) =>
      args.includes('logs')
        ? { stdout: ++polls < 3 ? 'compiling…' : '✓ Ready in 120ms' }
        : 0,
    );
    await startWebFrontProd({ exec, sleep });
    expect(exec.lines()[0]).toBe(`${E2E} up -d --build web-front`);
    expect(exec.lines()[1]).toBe(
      'docker compose logs --no-log-prefix --tail 8 web-front',
    );
    expect(polls).toBe(3);
  });

  it('arrête l’outil si le build échoue', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('--build') ? 1 : 0,
    );
    await expect(startWebFrontProd({ exec, sleep })).rejects.toThrow(
      'Échec du build',
    );
  });

  it('présente un Ctrl+C pendant le build comme une interruption, pas un échec', async () => {
    const controller = new AbortController();
    const exec = fakeExec(() => {
      controller.abort();
      return 130;
    });
    await expect(
      startWebFrontProd({ exec, sleep, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('affiche les derniers journaux si Next ne démarre pas', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('logs') ? { stdout: 'Error: build failed' } : 0,
    );
    await expect(startWebFrontProd({ exec, sleep })).rejects.toBeInstanceOf(
      ToolError,
    );
    expect(console.error).toHaveBeenCalledWith('Error: build failed');
  });
});

describe('startWebBackForE2e', () => {
  it('recrée web-back, attend sa sonde, puis vérifie le mailer dans le conteneur', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('printenv') ? { stdout: 'in-memory\n' } : 0,
    );
    let calls = 0;
    const fetch = vi.fn(
      async () => new Response('', { status: ++calls < 2 ? 503 : 200 }),
    );
    await startWebBackForE2e({ exec, sleep, fetch });
    expect(fetch).toHaveBeenCalledWith(
      'http://localhost:3000/api/health/ready',
    );
    expect(exec.lines()).toEqual([
      `${E2E} up -d --force-recreate web-back`,
      'docker compose exec -T web-back printenv MAILER_ADAPTER',
    ]);
  });

  it('refuse de lancer les tests si le mailer n’est pas en mémoire', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('printenv') ? { stdout: 'brevo' } : 0,
    );
    const fetch = vi.fn(async () => new Response('', { status: 200 }));
    await expect(startWebBackForE2e({ exec, sleep, fetch })).rejects.toThrow(
      'MAILER_ADAPTER=brevo',
    );
  });

  it('affiche les journaux si web-back ne revient pas (sonde injoignable)', async () => {
    const exec = fakeExec((_command, args) =>
      args.includes('logs') ? { stdout: 'Nest crashed' } : 0,
    );
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(startWebBackForE2e({ exec, sleep, fetch })).rejects.toThrow(
      "web-back n'est pas revenu à temps.",
    );
    expect(console.error).toHaveBeenCalledWith('Nest crashed');
  });
});

describe('restoreWebDev', () => {
  it('recrée web-front (volumes anonymes renouvelés) puis web-back, sans override', async () => {
    const exec = fakeExec();
    await restoreWebDev(exec);
    expect(exec.lines()).toEqual([
      'docker compose up -d --force-recreate --renew-anon-volumes web-front',
      'docker compose up -d --force-recreate web-back',
    ]);
    expect(console.log).toHaveBeenCalledWith(
      '✅ web-front et web-back en configuration de dev',
    );
  });

  it('ne lève pas si Docker échoue (appelé dans un finally), mais donne les commandes à relancer', async () => {
    await expect(restoreWebDev(fakeExec(() => 1))).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining(
        'docker compose up -d --force-recreate --renew-anon-volumes web-front',
      ),
    );
  });
});
