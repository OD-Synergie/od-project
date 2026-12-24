import { describe, expect, it, vi } from 'vitest';

import { baseUrlOf, probe, PROBES } from './health-check.ts';

describe('probe', () => {
  it('rend le code HTTP et le corps de la réponse', async () => {
    const fetchFn = vi.fn(
      async () => new Response('{"status":"ok"}', { status: 200 }),
    );
    expect(await probe('https://ex.test/api/health', 5000, fetchFn)).toEqual({
      status: 200,
      body: '{"status":"ok"}',
    });
    expect(fetchFn).toHaveBeenCalledWith('https://ex.test/api/health', {
      signal: expect.any(AbortSignal),
    });
  });

  it('rend le code d’une réponse en erreur', async () => {
    const fetchFn = vi.fn(async () => new Response('down', { status: 503 }));
    expect((await probe('https://ex.test', 5000, fetchFn)).status).toBe(503);
  });

  it('rend 0 sans réponse (réseau coupé, délai dépassé)', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await probe('https://ex.test', 5000, fetchFn)).toEqual({
      status: 0,
      body: '',
    });
  });

  it('abandonne une requête trop lente', async () => {
    const fetchFn = (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    expect((await probe('https://ex.test', 10, fetchFn)).status).toBe(0);
  });
});

describe('baseUrlOf', () => {
  it('retire les barres finales', () => {
    expect(baseUrlOf('https://ex.test//')).toBe('https://ex.test');
  });

  it('prend l’URL par défaut sans argument', () => {
    expect(baseUrlOf(undefined)).toBe('https://mondomain.com');
  });
});

describe('PROBES', () => {
  it('interroge l’API puis le front, dans cet ordre', () => {
    expect(PROBES.map((check) => check.path)).toEqual([
      '/api/health',
      '/api/health/ready',
      '/api/health/live',
      '/',
    ]);
  });
});
