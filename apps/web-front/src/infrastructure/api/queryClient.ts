import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query';

/**
 * Crée un QueryClient configuré avec :
 *
 * - Les erreurs de queries/mutations sont remontées globalement à l'ErrorProvider
 *   via `handleError`, sauf si :
 *   - La query a `meta: { silent: true }` (cas typique : `/me` qui peut 401 légitimement)
 *   - La mutation définit son propre `onError` local (cas typique : formulaire qui
 *     affiche l'erreur inline plutôt que de naviguer vers /error)
 *
 * - staleTime à 5 min : on évite les re-fetch agressifs en navigation interne
 * - retry: 1 sur les queries (1 seul retry sur erreur réseau, pas de retry sur 4xx)
 *
 * Le QueryClient est créé via factory pour permettre l'injection du handleError
 * (qui dépend du contexte React).
 */
export function createQueryClient(
  handleError: (message: string) => void,
): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
        retry: (failureCount, error) => {
          // Pas de retry sur 4xx (erreur client)
          const status = (error as { response?: { status?: number } })?.response
            ?.status;
          if (status && status >= 400 && status < 500) return false;
          return failureCount < 1;
        },
      },
      mutations: {
        retry: false,
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.silent) return;
        handleError((error as Error).message);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        // Si la mutation a un onError local, on skip le global (le local prend le relais)
        if (mutation.options.onError) return;
        handleError((error as Error).message);
      },
    }),
  });
}
