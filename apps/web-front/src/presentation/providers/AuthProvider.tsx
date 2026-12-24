'use client';

import React, { createContext } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getMe, logoutApi } from '@api/auth.api';
import { isSessionRejected } from '@api/session-errors';
import { useError } from '@hooks/useError';
import type { UserProfile, AuthContextType } from '@typings/auth';

const AuthContext = createContext<AuthContextType | null>(null);

export { AuthContext };

/**
 * Clé de query partagée pour `/me`.
 * Importée par les composants/hooks qui doivent invalider la session
 * (ex: après login, signup, change role, etc.).
 */
export const ME_QUERY_KEY = ['auth', 'me'] as const;

/**
 * `null` si le serveur refuse la session (visiteur non connecté). Une panne
 * passagère est relancée : elle ne dit rien de la session.
 */
async function loadSession(): Promise<UserProfile | null> {
  try {
    return await getMe();
  } catch (error) {
    if (isSessionRejected(error)) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { handleError } = useError();
  const queryClient = useQueryClient();

  // Sur une panne passagère, react-query garde le dernier profil connu.
  const meQuery = useQuery<UserProfile | null>({
    queryKey: ME_QUERY_KEY,
    queryFn: loadSession,
    staleTime: 5 * 60 * 1000,
    meta: { silent: true },
  });

  const logoutMutation = useMutation({
    mutationFn: logoutApi,
    onSuccess: () => {
      // Purge totale du cache : sinon les queries d'un autre user (admin
      // list, infos, etc.) restent visibles pendant que les nouvelles
      // refetchent. clear() évite la fuite transitoire entre 2 sessions.
      queryClient.clear();
      router.push('/login');
    },
    onError: (error) => {
      // En cas d'échec du logout serveur, on déconnecte quand même côté client.
      queryClient.clear();
      const err = error as { userMessage?: string };
      handleError(
        err.userMessage || 'Une erreur est survenue lors de la déconnexion',
      );
      router.push('/login');
    },
  });

  async function logout() {
    await logoutMutation.mutateAsync();
  }

  /**
   * Force un re-fetch de `/me`. Retourne le user fraîchement chargé, `null` si
   * non connecté, ou le dernier connu si le serveur ne répond pas.
   * Utilisé par exemple après un login pour propager la session aux composants qui consomment useAuth.
   */
  async function refresh(): Promise<UserProfile | null> {
    try {
      return await queryClient.fetchQuery<UserProfile | null>({
        queryKey: ME_QUERY_KEY,
        queryFn: loadSession,
        staleTime: 0, // force refetch
      });
    } catch {
      return queryClient.getQueryData<UserProfile>(ME_QUERY_KEY) ?? null;
    }
  }

  const user = meQuery.data ?? null;

  const value: AuthContextType = {
    user,
    loading: meQuery.isLoading,
    isAuthenticated: !!user,
    unavailable: meQuery.isError && !user,
    logout,
    refresh,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
