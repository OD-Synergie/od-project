import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Helper de test : crée un QueryClient minimal (sans cache, sans retry)
 * et wrap les enfants. À utiliser dans les tests unitaires de composants
 * qui consomment des hooks TanStack Query.
 */
export function TestQueryProvider({ children }: { children: React.ReactNode }) {
  // Nouveau client par test pour isoler le cache
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
