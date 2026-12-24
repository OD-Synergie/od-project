import { useCallback, useSyncExternalStore } from 'react';

/**
 * Souscrit à une media query via `useSyncExternalStore` (pattern React idiomatique
 * pour un store externe : pas de setState dans un effet). `getServerSnapshot`
 * renvoie `false` — `window.matchMedia` n'existe pas au SSR Next ; on part donc
 * du plus petit breakpoint (mobile-first) et on se réaligne à l'hydratation.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onStoreChange);
      return () => media.removeEventListener('change', onStoreChange);
    },
    [query],
  );

  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useIsDesktop(): boolean {
  return useMediaQuery('(min-width: 1024px)'); // lg
}

export function useIsTablet(): boolean {
  return useMediaQuery('(min-width: 768px)'); // md
}
