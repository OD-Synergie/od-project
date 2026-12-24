'use client';

import React from 'react';
import { AuthProvider } from '@providers/AuthProvider';
import { ErrorProvider } from '@providers/ErrorProvider';
import { QueryProvider } from '@providers/QueryProvider';
import { useAppInitialization } from '@hooks/useAppInitialization';

interface AppProvidersProps {
  children: React.ReactNode;
}

/**
 * Frontière client unique de l'app (montée par le RootLayout serveur).
 *
 * Composition : ErrorProvider → QueryProvider → AuthProvider →
 * children. SidebarProvider est ajouté plus bas dans le shell
 * (App), car c'est de la zone d'affichage authentifiée.
 *
 * `useAppInitialization()` initialise le token CSRF au démarrage, au-dessus de la composition.
 */
export function AppProviders({ children }: AppProvidersProps) {
  useAppInitialization();

  return (
    <ErrorProvider>
      <QueryProvider>
        <AuthProvider>{children}</AuthProvider>
      </QueryProvider>
    </ErrorProvider>
  );
}
