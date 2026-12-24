'use client';

import { useEffect, useState } from 'react';

/**
 * Lit un paramètre du fragment d'URL (`#nom=valeur`, même format qu'une query).
 *
 * Le fragment n'est jamais envoyé au serveur : on y place les jetons et adresses
 * des liens reçus par mail, pour qu'ils n'apparaissent dans aucun journal d'accès.
 * Contrepartie : il n'est lisible que dans le navigateur, après le montage.
 *
 * Renvoie `undefined` tant que le fragment n'a pas été lu (rendu serveur,
 * premier rendu), `null` si le paramètre est absent, sa valeur sinon.
 */
export function useHashParam(name: string): string | null | undefined {
  const [value, setValue] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const read = () =>
      setValue(new URLSearchParams(window.location.hash.slice(1)).get(name));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [name]);

  return value;
}
