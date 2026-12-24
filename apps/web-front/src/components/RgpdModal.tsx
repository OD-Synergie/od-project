'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@hooks/useAuth';
import { updateRgpdConsent } from '@api/users.api';
import { Role } from '@typings/auth';
import { Button } from '@/components/ui/button';
import { Cookie } from 'lucide-react';

export default function RgpdModal() {
  const { user, isAuthenticated, refresh } = useAuth();
  // Fermé manuellement (clic « J'ai compris ») — ferme instantanément le temps
  // que le refresh() propage le consentement.
  const [dismissed, setDismissed] = useState(false);
  // Reveal différé (anti-flash au chargement).
  const [delayElapsed, setDelayElapsed] = useState(false);

  // `open` est *dérivé* de l'état auth : pas de setState synchrone dans l'effet.
  // Cible : un USER authentifié qui n'a pas encore consenti.
  const eligible =
    isAuthenticated &&
    !!user &&
    user.role === Role.USER &&
    !(user.userInfos?.rgpdConsent ?? false);

  // Seul effet de bord : armer le timer de reveal. Le setState vit dans le
  // callback du timer (pas dans le corps de l'effet).
  useEffect(() => {
    if (!eligible) return;
    const id = setTimeout(() => setDelayElapsed(true), 500);
    return () => clearTimeout(id);
  }, [eligible]);

  const handleAccept = async () => {
    setDismissed(true);
    try {
      await updateRgpdConsent(true);
      await refresh();
    } catch (error) {
      console.error(
        'Erreur lors de la mise à jour du consentement RGPD',
        error,
      );
    }
  };

  if (!eligible || !delayElapsed || dismissed) return null;

  return (
    <div
      data-testid="rgpd-modal"
      className="fixed bottom-0 left-0 right-0 z-50 border-t-[3px] border-primary bg-background shadow-lg max-h-[80vh] overflow-auto"
    >
      <div className="p-4 sm:p-6 max-w-5xl mx-auto">
        <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
          <div className="flex-1 flex gap-3 items-center">
            <Cookie className="h-6 w-6 text-primary shrink-0" />
            <p className="text-sm">
              Nous utilisons uniquement des <strong>cookies techniques</strong>{' '}
              (authentification, sécurité). Aucun cookie marketing.{' '}
              <strong>Vos données ne sont jamais revendues.</strong>
            </p>
          </div>
          <div className="shrink-0">
            <Button onClick={handleAccept} data-testid="rgpd-accept-button">
              J'ai compris
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
