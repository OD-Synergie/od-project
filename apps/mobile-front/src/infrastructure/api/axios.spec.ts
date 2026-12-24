import {
    describe,
    it,
    expect,
    jest,
    beforeEach,
    afterEach,
} from '@jest/globals';

// On capture les handlers d'intercepteurs au moment où axios.ts appelle
// `api.interceptors.X.use(handler)`. Une fois capturés on les invoque
// directement avec un payload simulé pour valider la logique pure.
interface FakeConfig {
    headers: Record<string, string>;
}

let requestHandler: (config: FakeConfig) => Promise<FakeConfig>;
let responseOkHandler: (response: unknown) => unknown;
let responseErrHandler: (error: unknown) => Promise<unknown>;

const mockApi = jest.fn() as unknown as jest.Mock<
    (...args: unknown[]) => Promise<unknown>
> & {
    post: jest.Mock<(...args: unknown[]) => Promise<unknown>>;
    interceptors: unknown;
};
mockApi.interceptors = {
    request: {
        use: (h: typeof requestHandler) => {
            requestHandler = h;
        },
    },
    response: {
        use: (ok: typeof responseOkHandler, err: typeof responseErrHandler) => {
            responseOkHandler = ok;
            responseErrHandler = err;
        },
    },
};
mockApi.post = jest.fn();

jest.mock('axios', () => ({
    __esModule: true,
    default: { create: jest.fn(() => mockApi) },
}));

process.env.EXPO_PUBLIC_API_URL = 'http://test.local/api';

const mockGetDeviceId = jest.fn<() => Promise<string>>();
jest.mock('../device-id', () => ({
    getDeviceId: () => mockGetDeviceId(),
}));

jest.mock('../storage/secure-store.storage', () => ({
    secureStorage: {
        getAccessToken: jest.fn(),
        setAccessToken: jest.fn(),
        getRefreshToken: jest.fn(),
        setRefreshToken: jest.fn(),
        clearTokens: jest.fn(),
        getDeviceId: jest.fn(),
        setDeviceId: jest.fn(),
        getTrustToken: jest.fn(() => Promise.resolve(null)),
        setTrustToken: jest.fn(() => Promise.resolve()),
        clearTrustToken: jest.fn(() => Promise.resolve()),
    },
}));

// Réassigné dans beforeEach APRÈS jest.resetModules() : le reset invalide le
// registre, donc l'instance du mock secureStorage consommée par axios.ts est
// recréée à chaque test. Garder une ref figée du top-level pointerait sur une
// instance morte (les mockResolvedValue ne seraient pas vus par l'intercepteur).
let secureStorage: typeof import('../storage/secure-store.storage').secureStorage;

beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGetDeviceId.mockResolvedValue('device-0123456789abcdef');
    mockApi.mockReset();
    mockApi.post.mockReset();
    // Re-require après resetModules pour réenregistrer les intercepteurs (et
    // surtout réinitialiser les flags `isRefreshing` / `failedQueue` qui sont
    // module-scoped et persisteraient entre tests sinon).
    // require (sync) plutôt que import() dynamique : Jest CJS ne supporte pas
    // les callbacks d'import dynamique sans --experimental-vm-modules.
    // Même génération de modules → secureStorage ici === celui que require('./axios') consomme.
    secureStorage = require('../storage/secure-store.storage').secureStorage;
    require('./axios');
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('axios — instance configuration', () => {
    it('creates the instance with EXPO_PUBLIC_API_URL as baseURL', () => {
        const axios = require('axios').default;
        expect(axios.create).toHaveBeenCalledWith({
            baseURL: 'http://test.local/api',
        });
    });
});

describe('axios — request interceptor', () => {
    it('adds Authorization header from Keychain when token is present', async () => {
        jest.mocked(secureStorage.getAccessToken).mockResolvedValue(
            'token-xyz',
        );
        const config: FakeConfig = { headers: {} };

        const result = await requestHandler(config);

        expect(result.headers.Authorization).toBe('Bearer token-xyz');
    });

    it('does not set Authorization when Keychain returns null', async () => {
        jest.mocked(secureStorage.getAccessToken).mockResolvedValue(null);
        const config: FakeConfig = { headers: {} };

        const result = await requestHandler(config);

        expect(result.headers.Authorization).toBeUndefined();
    });

    it('sends the device id in X-Device-Id', async () => {
        jest.mocked(secureStorage.getAccessToken).mockResolvedValue(null);
        const config: FakeConfig = { headers: {} };

        const result = await requestHandler(config);

        expect(result.headers['X-Device-Id']).toBe('device-0123456789abcdef');
    });

    it('still sends the request (without the header) when the device id cannot be read', async () => {
        jest.mocked(secureStorage.getAccessToken).mockResolvedValue(
            'token-xyz',
        );
        mockGetDeviceId.mockRejectedValue(new Error('keychain locked'));
        const config: FakeConfig = { headers: {} };

        const result = await requestHandler(config);

        expect(result.headers['X-Device-Id']).toBeUndefined();
        expect(result.headers.Authorization).toBe('Bearer token-xyz');
    });
});

describe('axios — response interceptor (success path)', () => {
    it('passes successful responses through unchanged', () => {
        const response = { status: 200, data: { ok: true } };
        expect(responseOkHandler(response)).toBe(response);
    });
});

describe('axios — response interceptor (errors, no-refresh paths)', () => {
    it('does not try to refresh on non-401 errors', async () => {
        const error = {
            config: { url: '/users', headers: {}, _retry: undefined },
            response: { status: 500, data: {} },
            message: 'Server error',
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            userMessage: 'Server error',
        });
        expect(secureStorage.getRefreshToken).not.toHaveBeenCalled();
        expect(mockApi.post).not.toHaveBeenCalled();
    });

    it('does not try to refresh on 401 from /auth/login (avoid loop)', async () => {
        const error = {
            config: { url: '/auth/login', headers: {}, _retry: undefined },
            response: {
                status: 401,
                data: { userMessage: 'Identifiants invalides' },
            },
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            userMessage: 'Identifiants invalides',
        });
        expect(secureStorage.getRefreshToken).not.toHaveBeenCalled();
    });

    it('does not try to refresh on 401 from /auth/refresh (avoid loop)', async () => {
        const error = {
            config: { url: '/auth/refresh', headers: {}, _retry: undefined },
            response: { status: 401 },
        };

        await expect(responseErrHandler(error)).rejects.toBeDefined();
        expect(secureStorage.getRefreshToken).not.toHaveBeenCalled();
    });

    it('does not retry a request that already has _retry=true', async () => {
        const error = {
            config: { url: '/users/me', headers: {}, _retry: true },
            response: { status: 401 },
        };

        await expect(responseErrHandler(error)).rejects.toBeDefined();
        expect(secureStorage.getRefreshToken).not.toHaveBeenCalled();
    });

    it('does not crash and still attempts a refresh when the original request has no url at all (optional chaining)', async () => {
        jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
            'refresh-old',
        );
        mockApi.post.mockResolvedValueOnce({
            data: { accessToken: 'access-new', refreshToken: 'refresh-new' },
        });
        mockApi.mockResolvedValueOnce({
            status: 200,
            data: { replayed: true },
        });

        const error = {
            config: { headers: {}, _retry: undefined },
            response: { status: 401 },
        };

        await expect(responseErrHandler(error)).resolves.toMatchObject({
            data: { replayed: true },
        });
        expect(mockApi.post).toHaveBeenCalledWith('/auth/refresh', {
            refreshToken: 'refresh-old',
        });
    });

    it('enriches errors with userMessage from response.data.userMessage', async () => {
        const error = {
            config: { url: '/users', headers: {} },
            response: { status: 400, data: { userMessage: 'Champ requis' } },
            message: 'Bad request',
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            userMessage: 'Champ requis',
        });
    });

    it('falls back to response.data.message when userMessage is absent', async () => {
        const error = {
            config: { url: '/users', headers: {} },
            response: { status: 400, data: { message: 'Validation failed' } },
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            userMessage: 'Validation failed',
        });
    });

    it('falls back to a generic message when no error info is available', async () => {
        const error = { config: { url: '/users', headers: {} } };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            userMessage: 'Une erreur est survenue',
        });
    });

    it('falls back safely when response is present but data is not (optional chaining)', async () => {
        const error = {
            config: { url: '/users', headers: {} },
            response: { status: 500 },
            message: 'Server exploded',
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            userMessage: 'Server exploded',
            errorCode: undefined,
        });
    });

    it('surfaces the backend errorCode when present', async () => {
        const error = {
            config: { url: '/auth/login', headers: {} },
            response: {
                status: 403,
                data: {
                    userMessage: 'Compte bloqué',
                    errorCode: 'LOGIN_RECOVERY_REQUIRED',
                },
            },
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            errorCode: 'LOGIN_RECOVERY_REQUIRED',
        });
    });

    it('leaves errorCode undefined when the backend does not provide one', async () => {
        const error = {
            config: { url: '/auth/login', headers: {} },
            response: {
                status: 401,
                data: { userMessage: 'Identifiants invalides' },
            },
        };

        await expect(responseErrHandler(error)).rejects.toMatchObject({
            errorCode: undefined,
        });
    });
});

describe('axios — response interceptor (refresh path)', () => {
    it('refreshes tokens, stores them, and replays the original request', async () => {
        jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
            'refresh-old',
        );
        // 1er call après refresh OK : POST /auth/refresh → nouveaux tokens
        mockApi.post.mockResolvedValueOnce({
            data: { accessToken: 'access-new', refreshToken: 'refresh-new' },
        });
        // 2e call : replay de la requête originale via api(originalRequest)
        mockApi.mockResolvedValueOnce({
            status: 200,
            data: { replayed: true },
        });

        const error = {
            config: { url: '/users/me', headers: {}, _retry: undefined },
            response: { status: 401 },
        };

        const result = await responseErrHandler(error);

        expect(mockApi.post).toHaveBeenCalledWith('/auth/refresh', {
            refreshToken: 'refresh-old',
        });
        expect(secureStorage.setAccessToken).toHaveBeenCalledWith('access-new');
        expect(secureStorage.setRefreshToken).toHaveBeenCalledWith(
            'refresh-new',
        );
        // _retry doit être posé pour éviter une boucle si le replay 401
        expect(error.config._retry).toBe(true);
        expect(result).toMatchObject({ data: { replayed: true } });
    });

    it('clears tokens and rejects if no refresh token is available in Keychain', async () => {
        jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(null);

        const error = {
            config: { url: '/users/me', headers: {}, _retry: undefined },
            response: { status: 401 },
        };

        await expect(responseErrHandler(error)).rejects.toBe(error);
        expect(secureStorage.clearTokens).toHaveBeenCalled();
        expect(mockApi.post).not.toHaveBeenCalled();
    });

    it.each([401, 403])(
        'clears tokens when the server rejects the refresh (%i)',
        async (status) => {
            jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
                'refresh-old',
            );
            const rejection = { message: 'rejected', response: { status } };
            mockApi.post.mockRejectedValueOnce(rejection);

            const error = {
                config: { url: '/users/me', headers: {}, _retry: undefined },
                response: { status: 401 },
            };

            await expect(responseErrHandler(error)).rejects.toBe(rejection);
            expect(secureStorage.clearTokens).toHaveBeenCalled();
            expect(secureStorage.setAccessToken).not.toHaveBeenCalled();
        },
    );

    it.each([
        ['a network failure', new Error('Network Error')],
        ['a server error', { message: 'boom', response: { status: 500 } }],
    ])(
        'keeps the session when the refresh fails on %s',
        async (_label, failure) => {
            jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
                'refresh-old',
            );
            mockApi.post.mockRejectedValueOnce(failure);

            const error = {
                config: { url: '/users/me', headers: {}, _retry: undefined },
                response: { status: 401 },
            };

            await expect(responseErrHandler(error)).rejects.toBe(failure);
            expect(secureStorage.clearTokens).not.toHaveBeenCalled();
        },
    );

    it('queues concurrent 401s and replays them once the in-flight refresh succeeds', async () => {
        jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
            'refresh-old',
        );

        // Promesse de refresh contrôlée manuellement
        let resolveRefresh: (v: unknown) => void = () => {};
        mockApi.post.mockReturnValueOnce(
            new Promise((resolve) => {
                resolveRefresh = resolve;
            }),
        );
        // Replays après refresh : 2 calls api(originalRequest) successifs
        mockApi.mockResolvedValue({ status: 200, data: { replayed: true } });

        const errorA = {
            config: { url: '/users/me', headers: {}, _retry: undefined },
            response: { status: 401 },
        };
        const errorB = {
            config: { url: '/users/123', headers: {}, _retry: undefined },
            response: { status: 401 },
        };

        // Lance les deux en parallèle ; le premier déclenche le refresh,
        // le second doit attendre dans la queue.
        const promiseA = responseErrHandler(errorA);
        const promiseB = responseErrHandler(errorB);

        // Drainer les microtasks pour laisser les handlers atteindre l'appel
        // /auth/refresh (await getRefreshToken puis api.post).
        await new Promise((resolve) => setTimeout(resolve, 0));

        // À ce stade, un seul appel à /auth/refresh doit avoir été émis
        expect(mockApi.post).toHaveBeenCalledTimes(1);

        // Débloque le refresh
        resolveRefresh({
            data: { accessToken: 'access-new', refreshToken: 'refresh-new' },
        });

        const [resA, resB] = await Promise.all([promiseA, promiseB]);

        expect(resA).toMatchObject({ data: { replayed: true } });
        expect(resB).toMatchObject({ data: { replayed: true } });
        // Toujours un seul refresh — la queue a bien dédupliqué
        expect(mockApi.post).toHaveBeenCalledTimes(1);
    });

    it('rejects every queued 401 when the in-flight refresh fails', async () => {
        jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
            'refresh-old',
        );

        let rejectRefresh: (e: unknown) => void = () => {};
        mockApi.post.mockReturnValueOnce(
            new Promise((_resolve, reject) => {
                rejectRefresh = reject;
            }),
        );
        const refreshError = new Error('refresh down');

        const errorA = {
            config: { url: '/a', headers: {}, _retry: undefined },
            response: { status: 401 },
        };
        const errorB = {
            config: { url: '/b', headers: {}, _retry: undefined },
            response: { status: 401 },
        };

        const promiseA = responseErrHandler(errorA);
        const promiseB = responseErrHandler(errorB);

        await new Promise((resolve) => setTimeout(resolve, 0));
        rejectRefresh(refreshError);

        await expect(promiseA).rejects.toBe(refreshError);
        await expect(promiseB).rejects.toBe(refreshError);
        expect(mockApi).not.toHaveBeenCalled(); // aucun replay
    });

    it('resets isRefreshing after a completed refresh so a later 401 triggers a fresh refresh (not queued)', async () => {
        jest.mocked(secureStorage.getRefreshToken).mockResolvedValue(
            'refresh-old',
        );
        mockApi.post.mockResolvedValueOnce({
            data: { accessToken: 'access-1', refreshToken: 'refresh-1' },
        });
        mockApi.mockResolvedValueOnce({
            status: 200,
            data: { replayed: true },
        });

        const first = {
            config: { url: '/a', headers: {}, _retry: undefined },
            response: { status: 401 },
        };
        await responseErrHandler(first);
        expect(mockApi.post).toHaveBeenCalledTimes(1);

        // Un 2e 401, après que le premier refresh est terminé, doit déclencher
        // un NOUVEL appel /auth/refresh (pas rester coincé en file d'attente
        // parce que `isRefreshing` serait resté à `true`).
        mockApi.post.mockResolvedValueOnce({
            data: { accessToken: 'access-2', refreshToken: 'refresh-2' },
        });
        mockApi.mockResolvedValueOnce({
            status: 200,
            data: { replayed: true },
        });

        const second = {
            config: { url: '/b', headers: {}, _retry: undefined },
            response: { status: 401 },
        };
        await responseErrHandler(second);
        expect(mockApi.post).toHaveBeenCalledTimes(2);
    });
});

describe('axios — configuration invariant', () => {
    it('throws at module load when EXPO_PUBLIC_API_URL is missing', async () => {
        const original = process.env.EXPO_PUBLIC_API_URL;
        jest.resetModules();
        delete process.env.EXPO_PUBLIC_API_URL;

        expect(() => require('./axios')).toThrow(
            'EXPO_PUBLIC_API_URL manquant',
        );

        process.env.EXPO_PUBLIC_API_URL = original;
    });

    describe('HTTPS required outside dev', () => {
        const originalUrl = process.env.EXPO_PUBLIC_API_URL;
        const originalDev = (globalThis as { __DEV__?: boolean }).__DEV__;

        function loadWith(url: string, isDev: boolean) {
            jest.resetModules();
            process.env.EXPO_PUBLIC_API_URL = url;
            (globalThis as { __DEV__?: boolean }).__DEV__ = isDev;
            return () => require('./axios');
        }

        afterEach(() => {
            process.env.EXPO_PUBLIC_API_URL = originalUrl;
            (globalThis as { __DEV__?: boolean }).__DEV__ = originalDev;
        });

        it('refuses an http:// API in a release build (tokens would travel in clear)', () => {
            expect(loadWith('http://api.example.com/api', false)).toThrow(
                'https:// hors dev',
            );
        });

        it('accepts an https:// API in a release build', () => {
            expect(
                loadWith('https://api.example.com/api', false),
            ).not.toThrow();
        });

        it('keeps accepting the local http:// back in dev builds', () => {
            expect(loadWith('http://localhost:3001/api', true)).not.toThrow();
        });
    });
});
