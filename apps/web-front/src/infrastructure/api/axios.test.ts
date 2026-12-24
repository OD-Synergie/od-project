import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * On mocke `axios.create` pour récupérer un instance contrôlable :
 * - callable (`api(originalRequest)` lors d'un retry)
 * - `.post` mockable (le `/auth/refresh`)
 * - les intercepteurs poussent leurs handlers dans des tableaux qu'on inspecte.
 */
const mocks = vi.hoisted(() => {
  const requestHandlers: Array<(config: unknown) => unknown> = [];
  const responseHandlers: Array<{
    onFulfilled: (r: unknown) => unknown;
    onRejected: (e: unknown) => unknown;
  }> = [];
  type RequestHandler = (typeof requestHandlers)[number];
  type ResponseHandlers = (typeof responseHandlers)[number];
  const instance = Object.assign(vi.fn(), {
    post: vi.fn(),
    get: vi.fn(),
    interceptors: {
      request: { use: (fn: RequestHandler) => requestHandlers.push(fn) },
      response: {
        use: (
          onFulfilled: ResponseHandlers['onFulfilled'],
          onRejected: ResponseHandlers['onRejected'],
        ) => responseHandlers.push({ onFulfilled, onRejected }),
      },
    },
  });
  return { instance, requestHandlers, responseHandlers };
});

vi.mock('axios', () => ({
  default: { create: vi.fn(() => mocks.instance) },
}));

// L'import enregistre les intercepteurs sur mocks.instance.
import axios from 'axios';
import './axios';

const mockedCreate = (axios as unknown as { create: ReturnType<typeof vi.fn> })
  .create;

const requestInterceptor = mocks.requestHandlers[0];
const responseRejected = mocks.responseHandlers[0].onRejected;
const responseFulfilled = mocks.responseHandlers[0].onFulfilled;
const api = mocks.instance;

beforeEach(() => {
  api.mockReset();
  api.post.mockReset();
  document.cookie = '__Host-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

describe('axios — instance configuration', () => {
  it('creates the instance with the relative /api base URL and cookies enabled', () => {
    expect(mockedCreate).toHaveBeenCalledWith({
      baseURL: '/api',
      withCredentials: true,
    });
  });
});

describe('axios — request interceptor (CSRF)', () => {
  it('injects the x-csrf-token header from the `__Host-token` cookie', () => {
    // jsdom tourne en http:// et refuse un cookie `__Host-` sans Secure : on
    // simule la valeur renvoyée par le navigateur (https) au lieu de l'écrire.
    const spy = vi
      .spyOn(document, 'cookie', 'get')
      .mockReturnValue('__Host-token=csrf-abc');
    const config = { headers: {} as Record<string, string> };

    const result = requestInterceptor(config) as typeof config;

    expect(result.headers['x-csrf-token']).toBe('csrf-abc');
    spy.mockRestore();
  });

  it('sends no header when the CSRF cookie is ambiguous (present twice)', () => {
    const spy = vi
      .spyOn(document, 'cookie', 'get')
      .mockReturnValue('__Host-token=first; __Host-token=second');
    const config = { headers: {} as Record<string, string> };

    const result = requestInterceptor(config) as typeof config;

    expect('x-csrf-token' in result.headers).toBe(false);
    spy.mockRestore();
  });

  it('does not set the header at all when no CSRF cookie is present', () => {
    const config = { headers: {} as Record<string, string> };

    const result = requestInterceptor(config) as typeof config;

    // On asserte l'ABSENCE de clé (pas juste `undefined`) : sinon poser
    // `headers['x-csrf-token'] = undefined` passerait inaperçu.
    expect('x-csrf-token' in result.headers).toBe(false);
  });
});

describe('axios — response interceptor (pass-through + error enrichment)', () => {
  it('returns the response unchanged on success', () => {
    const response = { data: 'ok' };
    expect(responseFulfilled(response)).toBe(response);
  });

  it('enriches a non-401 error with the backend userMessage', async () => {
    const error = {
      response: { status: 500, data: { userMessage: 'Erreur métier' } },
      config: { url: '/users' },
      message: 'Request failed',
    };
    await expect(responseRejected(error)).rejects.toMatchObject({
      userMessage: 'Erreur métier',
    });
  });

  it('surfaces the backend errorCode when present', async () => {
    const error = {
      response: {
        status: 403,
        data: {
          userMessage: 'Compte bloqué',
          errorCode: 'LOGIN_RECOVERY_REQUIRED',
        },
      },
      config: { url: '/auth/login' },
    };
    await expect(responseRejected(error)).rejects.toMatchObject({
      errorCode: 'LOGIN_RECOVERY_REQUIRED',
    });
  });

  it('leaves errorCode undefined when the backend does not provide one', async () => {
    const error = {
      response: {
        status: 401,
        data: { userMessage: 'Identifiants invalides' },
      },
      config: { url: '/auth/login' },
    };
    await expect(responseRejected(error)).rejects.toMatchObject({
      errorCode: undefined,
    });
  });

  it('falls back to data.message, then error.message, then a default', async () => {
    await expect(
      responseRejected({
        response: { status: 400, data: { message: 'msg' } },
        config: {},
      }),
    ).rejects.toMatchObject({ userMessage: 'msg' });

    await expect(
      responseRejected({
        response: { status: 400, data: {} },
        config: {},
        message: 'axios msg',
      }),
    ).rejects.toMatchObject({ userMessage: 'axios msg' });

    await expect(responseRejected({ config: {} })).rejects.toMatchObject({
      userMessage: 'Une erreur est survenue',
    });

    // response présent mais SANS data : l'optional chaining `?.data?.` doit
    // court-circuiter vers le message par défaut (sinon TypeError).
    await expect(
      responseRejected({ response: { status: 500 }, config: {} }),
    ).rejects.toMatchObject({ userMessage: 'Une erreur est survenue' });
  });
});

describe('axios — 401 transparent refresh', () => {
  it('refreshes then replays the original request on a first 401', async () => {
    api.post.mockResolvedValue(undefined); // /auth/refresh OK
    api.mockResolvedValue('REPLAYED'); // api(originalRequest)
    const error = { response: { status: 401 }, config: { url: '/users' } };

    const result = await responseRejected(error);

    expect(api.post).toHaveBeenCalledWith('/auth/refresh');
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/users', _retry: true }),
    );
    expect(result).toBe('REPLAYED');
  });

  it('rejects (and does not retry) when the refresh itself fails', async () => {
    const refreshError = new Error('refresh failed');
    api.post.mockRejectedValue(refreshError);
    const error = { response: { status: 401 }, config: { url: '/users' } };

    await expect(responseRejected(error)).rejects.toBe(refreshError);
    expect(api).not.toHaveBeenCalled(); // pas de replay
  });

  it('does not refresh on a 401 from /auth/login (enriches instead)', async () => {
    const error = {
      response: {
        status: 401,
        data: { userMessage: 'Identifiants invalides' },
      },
      config: { url: '/auth/login' },
    };
    await expect(responseRejected(error)).rejects.toMatchObject({
      userMessage: 'Identifiants invalides',
    });
    expect(api.post).not.toHaveBeenCalled();
  });

  it('does not refresh on a 401 from /auth/refresh (avoids a loop)', async () => {
    const error = {
      response: { status: 401, data: {} },
      config: { url: '/auth/refresh' },
    };
    await expect(responseRejected(error)).rejects.toBeDefined();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('does not refresh twice on an already-retried request', async () => {
    const error = {
      response: { status: 401, data: {} },
      config: { url: '/users', _retry: true },
    };
    await expect(responseRejected(error)).rejects.toBeDefined();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('does not crash and still attempts a refresh when originalRequest has no url at all (optional chaining)', async () => {
    api.post.mockResolvedValue(undefined);
    api.mockResolvedValue('REPLAYED');
    const error = { response: { status: 401 }, config: {} };

    await expect(responseRejected(error)).resolves.toBe('REPLAYED');
    expect(api.post).toHaveBeenCalledWith('/auth/refresh');
  });

  it('queues concurrent 401s and replays them once the refresh resolves', async () => {
    // Refresh "en vol" : on contrôle sa résolution manuellement.
    let resolveRefresh!: () => void;
    api.post.mockReturnValue(
      new Promise<void>((r) => {
        resolveRefresh = r;
      }),
    );
    api.mockResolvedValue('REPLAYED');

    const first = responseRejected({
      response: { status: 401 },
      config: { url: '/a' },
    });
    // Le 2e 401 arrive pendant que isRefreshing === true → mis en file.
    const second = responseRejected({
      response: { status: 401 },
      config: { url: '/b' },
    });

    resolveRefresh(); // refresh OK → la file est dépilée
    await expect(first).resolves.toBe('REPLAYED');
    await expect(second).resolves.toBe('REPLAYED');
    // Un seul appel à /auth/refresh pour les deux requêtes.
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('rejects every queued 401 when the in-flight refresh fails', async () => {
    let rejectRefresh!: (e: unknown) => void;
    api.post.mockReturnValue(
      new Promise<void>((_, rej) => {
        rejectRefresh = rej;
      }),
    );
    const refreshError = new Error('refresh down');

    const first = responseRejected({
      response: { status: 401 },
      config: { url: '/a' },
    });
    const second = responseRejected({
      response: { status: 401 },
      config: { url: '/b' },
    });

    rejectRefresh(refreshError); // refresh KO → la file est rejetée
    await expect(first).rejects.toBe(refreshError);
    await expect(second).rejects.toBe(refreshError);
    expect(api).not.toHaveBeenCalled(); // aucun replay
  });
});
