'use client';

import React, { createContext } from 'react';
import { useRouter } from 'next/navigation';
import { setFlashError } from '@/lib/flashError';

export interface ErrorContextType {
  handleError: (message: string) => void;
}

const ErrorContext = createContext<ErrorContextType | null>(null);

export { ErrorContext };

export function ErrorProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  const handleError = (message: string) => {
    // Next n'a pas d'état de navigation (router.push ne porte pas de `state`).
    // Le message passe par sessionStorage, pas par l'URL (cf. lib/flashError.ts).
    setFlashError(message);
    router.push('/error');
  };

  return (
    <ErrorContext.Provider value={{ handleError }}>
      {children}
    </ErrorContext.Provider>
  );
}
