import axios from 'axios';

// Fonction helper pour lire un cookie
function getCookie(name: string): string | undefined {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  // Stryker disable next-line OptionalChaining: pop() d'un tableau de deux éléments n'est jamais undefined
  if (parts.length === 2) return parts.pop()?.split(';').shift();
}

// Utiliser des chemins relatifs - fonctionne en dev (via Traefik) et en prod
export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const csrf = getCookie('__Host-token');
  if (csrf) {
    config.headers['x-csrf-token'] = csrf;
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

    // Si 401 et pas deja un retry, tenter le refresh
    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/refresh') &&
      !originalRequest.url?.includes('/auth/login')
    ) {
      if (isRefreshing) {
        // Attendre que le refresh en cours se termine
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(() => api(originalRequest));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        await api.post('/auth/refresh');
        processQueue(null);
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError);
        // Redirect vers login sera gere par AuthProvider
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // Extraire userMessage de la réponse backend
    const userMessage =
      error.response?.data?.userMessage ||
      error.response?.data?.message ||
      error.message ||
      'Une erreur est survenue';

    // errorCode : discriminant stable pour brancher la logique front sur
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
