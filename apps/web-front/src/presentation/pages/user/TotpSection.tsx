'use client';

import { useState } from 'react';
import type { TwoFactorMethod } from '@typings/auth';
import { Button } from '@/components/ui/button';
import { Smartphone } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { TotpEnrollmentSteps } from './TotpEnrollmentSteps';

interface TotpSectionProps {
  method: TwoFactorMethod;
  /** Appelé après un changement enregistré (rechargement du profil). */
  onChanged: () => Promise<void> | void;
}

/**
 * Application d'authentification d'un administrateur (obligatoire). Un admin
 * qui n'en a pas encore est envoyé sur `/totp-setup` avant d'arriver ici ;
 * cette section ne sert donc qu'à la remplacer (changement de téléphone).
 * Pas de retour au mail ni de code de secours.
 */
export function TotpSection({ method, onChanged }: TotpSectionProps) {
  const [replacing, setReplacing] = useState(false);

  const done = async () => {
    setReplacing(false);
    await onChanged();
  };

  return (
    <div className="mt-6 border-t pt-4" data-testid="totp-section">
      <h3 className="text-sm font-semibold mb-1 flex items-center gap-2">
        <Smartphone className="h-4 w-4 text-muted-foreground" />
        Application d&apos;authentification
      </h3>
      {method === 'TOTP' ? (
        <>
          <p className="text-sm mb-3" data-testid="totp-status">
            Active. Elle est demandée à chaque connexion.
          </p>
          <Button
            variant="outline"
            onClick={() => setReplacing(true)}
            data-testid="replace-totp-button"
          >
            Remplacer l&apos;application
          </Button>
        </>
      ) : (
        <p className="text-sm mb-3" data-testid="totp-status">
          À activer : elle est obligatoire pour les administrateurs.
        </p>
      )}

      {replacing && (
        <Dialog
          title="Remplacer l'application"
          onDismiss={() => setReplacing(false)}
          data-testid="totp-replace-dialog"
        >
          <TotpEnrollmentSteps
            mode="replace"
            onDone={() => void done()}
            onCancel={() => setReplacing(false)}
          />
        </Dialog>
      )}
    </div>
  );
}
