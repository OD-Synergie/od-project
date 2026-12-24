'use client';

import type { ReactNode } from 'react';

interface DialogProps {
  title: string;
  /** Fermeture par clic sur le fond (aucune si absente). */
  onDismiss?: () => void;
  'data-testid': string;
  children: ReactNode;
}

/**
 * Fenêtre modale : fond assombri, carte centrée. Sur un petit écran, clavier
 * ouvert, la carte ne dépasse jamais 90 % de la hauteur et son contenu défile :
 * les boutons du bas restent atteignables.
 */
export function Dialog({
  title,
  onDismiss,
  'data-testid': testId,
  children,
}: DialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={onDismiss} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative bg-background rounded-lg shadow-lg w-full max-w-md mx-4 p-4 sm:p-6 max-h-[90vh] overflow-y-auto"
        data-testid={testId}
      >
        <h2 className="text-lg font-semibold mb-2">{title}</h2>
        {children}
      </div>
    </div>
  );
}
