'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { readFlashError } from '@/lib/flashError';
import { Button } from '@/components/ui/button';

const DEFAULT_MESSAGE = 'Une erreur est survenue.';

// sessionStorage ne notifie pas l'onglet courant : rien à observer.
const subscribeNever = () => () => {};

export function ErrorPage() {
  const router = useRouter();
  // Le message est posé par ErrorProvider.handleError dans sessionStorage (jamais
  // lu depuis l'URL : un lien forgé ne doit pas pouvoir afficher un texte
  // arbitraire). Snapshot serveur = message par défaut, pour rester identique
  // au rendu serveur à l'hydratation.
  const message = useSyncExternalStore(
    subscribeNever,
    () => readFlashError() || DEFAULT_MESSAGE,
    () => DEFAULT_MESSAGE,
  );

  return (
    <div className="p-4 sm:p-6 md:p-12 text-center">
      <h1 className="text-2xl font-bold mb-4">Erreur</h1>
      <p className="mb-4">{message}</p>
      <Button onClick={() => router.push('/home')}>Retour à l’accueil</Button>
    </div>
  );
}
