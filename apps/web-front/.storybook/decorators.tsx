import React, { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@providers/AuthProvider';
import { ErrorContext } from '@providers/ErrorProvider';
import { SidebarContext } from '@providers/SidebarProvider';
import {
  Role,
  Gender,
  type AuthContextType,
  type UserProfile,
} from '@typings/auth';
import { api } from '@api/axios';

/**
 * Mocks des contextes React de l'app pour Storybook — aucune infra de mock
 * réseau (MSW...) dans ce projet, donc les composants connectés (Auth,
 * Sidebar, Error) sont mockés au niveau contexte plutôt qu'au niveau
 * réseau. Le routeur Next (`useRouter`/`usePathname`/`useSearchParams`) est
 * mocké automatiquement par `@storybook/nextjs-vite` — nécessite
 * `parameters: { nextjs: { appDirectory: true } }` sur la story/meta pour
 * tout composant qui appelle un hook de `next/navigation`.
 */

export function mockUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'user-1',
    email: 'user@example.com',
    firstName: 'Jane',
    lastName: 'Doe',
    role: Role.USER,
    userInfos: {
      userId: 'user-1',
      gender: Gender.FEMALE,
      birthdate: '1995-06-15',
      rgpdConsent: true,
    },
    ...overrides,
  };
}

export function mockAuthValue(
  overrides: Partial<AuthContextType> = {},
): AuthContextType {
  return {
    user: null,
    loading: false,
    isAuthenticated: false,
    unavailable: false,
    logout: async () => {},
    refresh: async () => null,
    ...overrides,
  };
}

interface MockProvidersProps {
  children: React.ReactNode;
  auth?: AuthContextType;
  sidebarInitiallyOpen?: boolean;
}

/**
 * Câble tous les contextes de l'app avec des valeurs mockées surchargeables.
 * `SidebarContext` reste réellement interactif (useState local) pour que les
 * stories puissent démontrer l'ouverture/fermeture au clic.
 */
export function MockProviders({
  children,
  auth = mockAuthValue(),
  sidebarInitiallyOpen = true,
}: MockProvidersProps) {
  const [isOpen, setIsOpen] = useState(sidebarInitiallyOpen);

  return (
    <ErrorContext.Provider value={{ handleError: () => {} }}>
      <AuthContext.Provider value={auth}>
        <SidebarContext.Provider
          value={{ isOpen, toggleSidebar: () => setIsOpen((v) => !v) }}
        >
          {children}
        </SidebarContext.Provider>
      </AuthContext.Provider>
    </ErrorContext.Provider>
  );
}

/** Décorateur par défaut : utilisateur non connecté. Pour un cas connecté, utiliser `MockProviders` directement dans `render`. */
export function withMockProviders(Story: () => React.ReactElement) {
  return (
    <MockProviders>
      <Story />
    </MockProviders>
  );
}

/**
 * `QueryClientProvider` avec un client frais par montage (pas de cache
 * partagé entre stories) — requis par tout composant utilisant
 * `useQuery`/`useMutation` (`AdminPage`, `UserInfos`...). Pas de retry, pour
 * que les states loading/error des stories restent déterministes.
 */
export function MockQueryClientProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false },
          mutations: { retry: false },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/**
 * Intercepte les réponses de l'instance axios partagée (`@api/axios`) pour
 * simuler un backend — aucune infra de mock réseau (MSW...) dans ce projet.
 * `handler` reçoit l'erreur axios enrichie (échec réseau réel, pas de backend
 * dans Storybook) et peut soit la laisser passer (`Promise.reject(error)`),
 * soit retourner une réponse synthétique `{ data, status, config }` (succès),
 * soit retourner `new Promise(() => {})` pour figer un état "loading".
 *
 * Usage : appeler dans un `useEffect` d'un petit composant wrapper local à la
 * story (cf. `AdminPage.stories.tsx`), et nettoyer au unmount via la fonction
 * retournée.
 */
export function installApiMock(
  handler: (error: {
    config?: { url?: string; method?: string };
    [key: string]: unknown;
  }) => unknown,
): () => void {
  const id = api.interceptors.response.use((response) => response, handler);
  return () => api.interceptors.response.eject(id);
}
