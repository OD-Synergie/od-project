import axios from 'axios';
import { secureStorage } from '../storage/secure-store.storage';
import { getDeviceId } from '../device-id';
import { isSessionRejected } from './session-errors';

const API_URL = process.env.EXPO_PUBLIC_API_URL;

if (!API_URL) {
    throw new Error(
        'EXPO_PUBLIC_API_URL manquant. Créer apps/mobile-front/.env (cf. .env.example) et rebuild.',
    );
}

// Hors dev, jamais de HTTP : les jetons circuleraient en clair. Un build de
// release pointé par erreur sur une URL http:// refuse de démarrer plutôt que
// de les exposer (le back de dev en http://localhost reste permis en Debug).
if (!__DEV__ && !API_URL.startsWith('https://')) {
    throw new Error(
        `EXPO_PUBLIC_API_URL doit être en https:// hors dev (reçu : ${API_URL}).`,
    );
}

export const api = axios.create({
    baseURL: API_URL,
});

// Request : ajouter le Bearer token depuis le stockage sécurisé
api.interceptors.request.use(async (config) => {
    const token = await secureStorage.getAccessToken();
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    // Identifiant d'appareil pour le journal d'audit du back (alerte "nouvel
    // appareil"). Optionnel : une panne du stockage ne doit pas bloquer l'appel.
    // Stryker disable next-line ArrowFunction: null ou undefined : aucun en-tête X-Device-Id dans les deux cas
    const deviceId = await getDeviceId().catch(() => null);
    if (deviceId) {
        config.headers['X-Device-Id'] = deviceId;
    }
    return config;
});

// Gestion du refresh token transparent
let isRefreshing = false;
let failedQueue: Array<{
    resolve: (value?: unknown) => void;
    reject: (reason?: unknown) => void;
}> = [];

function processQueue(error: unknown) {
    failedQueue.forEach((prom) => {
        if (error) {
            prom.reject(error);
        } else {
            prom.resolve();
        }
    });
    failedQueue = [];
}

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;

        if (
            error.response?.status === 401 &&
            !originalRequest._retry &&
            !originalRequest.url?.includes('/auth/refresh') &&
            !originalRequest.url?.includes('/auth/login')
        ) {
            if (isRefreshing) {
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                }).then(() => api(originalRequest));
            }

            originalRequest._retry = true;
            isRefreshing = true;

            try {
                const refreshToken = await secureStorage.getRefreshToken();
                // Rien à rafraîchir : c'est le 401 d'origine qui fait foi.
                if (!refreshToken) throw error;

                const { data } = await api.post('/auth/refresh', {
                    refreshToken,
                });
                await secureStorage.setAccessToken(data.accessToken);
                await secureStorage.setRefreshToken(data.refreshToken);

                processQueue(null);
                return api(originalRequest);
            } catch (refreshError) {
                processQueue(refreshError);
                // Seul un refus du serveur met fin à la session : passer dans un
                // tunnel pendant un rafraîchissement ne doit pas déconnecter.
                if (isSessionRejected(refreshError)) {
                    await secureStorage.clearTokens();
                }
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        const userMessage =
            error.response?.data?.userMessage ||
            error.response?.data?.message ||
            error.message ||
            'Une erreur est survenue';

        // errorCode : discriminant stable pour brancher la logique de l'app sur
        // un cas d'erreur précis — ne jamais matcher sur userMessage à la place
        // (texte destiné à l'affichage, casse au moindre changement de wording).
        const errorCode = error.response?.data?.errorCode;

        const enrichedError = {
            ...error,
            userMessage,
            errorCode,
            response: error.response,
        };

        return Promise.reject(enrichedError);
    },
);
