'use client';

import React, { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { useError } from '@hooks/useError';
import { createQueryClient } from '@api/queryClient';

/**
 * Wrap l'app dans un QueryClientProvider configuré.
 *
 * Doit être à l'intérieur de l'ErrorProvider pour avoir accès à `handleError`
 * (qui sert de fallback global pour les erreurs de queries/mutations).
 */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  const { handleError } = useError();
  // Initialiseur paresseux de useState : le QueryClient n'est créé qu'une fois
  // pour la durée de vie du composant (pattern recommandé par TanStack). On fige
  // le `handleError` initial — il n'est pas mémoïsé en amont, le recréer ferait
  // perdre le cache à chaque render.
  const [queryClient] = useState(() => createQueryClient(handleError));

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {process.env.NODE_ENV !== 'production' && (
        <ReactQueryDevtools initialIsOpen={false} />
      )}
    </QueryClientProvider>
  );
}
