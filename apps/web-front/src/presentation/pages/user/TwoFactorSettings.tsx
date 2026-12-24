'use client';

import { useState } from 'react';
import { setTwoFactor } from '@api/auth.api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Dialog } from '@/components/ui/dialog';
import { KeyRound, Loader2 } from 'lucide-react';
import type { TwoFactorMethod } from '@typings/auth';
import { TotpSection } from './TotpSection';

interface TwoFactorSettingsProps {
  /** Second facteur exigé à la connexion (état effectif renvoyé par /me). */
  enabled: boolean;
  /** Administrateur : obligatoire, non modifiable. */
  mandatory: boolean;
  /** Méthode appliquée à la connexion (le TOTP n'existe que pour un admin). */
  method?: TwoFactorMethod;
  /** Appelé après un changement enregistré (rechargement du profil). */
  onChanged: () => Promise<void> | void;
}

/**
 * Réglage du second facteur dans « Mes infos ». Activer est immédiat ;
 * désactiver demande le mot de passe (une session volée ne doit pas pouvoir
 * retirer la protection). Erreurs discriminées par `errorCode`. Un
 * administrateur (second facteur obligatoire) utilise une application
 * d'authentification, qu'il peut remplacer.
 */
export function TwoFactorSettings({
  enabled,
  mandatory,
  method = 'EMAIL',
  onChanged,
}: TwoFactorSettingsProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disableDialogOpen, setDisableDialogOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);

  const closeDialog = () => {
    setDisableDialogOpen(false);
    setPassword('');
    setDialogError(null);
  };

  const enable = async () => {
    setError(null);
    setPending(true);
    try {
      await setTwoFactor(true);
      await onChanged();
    } catch {
      setError("Impossible d'activer la double authentification");
    } finally {
      setPending(false);
    }
  };

  const confirmDisable = async () => {
    if (!password) return;
    setDialogError(null);
    setPending(true);
    try {
      await setTwoFactor(false, password);
      closeDialog();
      await onChanged();
    } catch (err: unknown) {
      const { errorCode, userMessage } = err as {
        errorCode?: string;
        userMessage?: string;
      };
      if (errorCode === 'INVALID_PASSWORD') {
        setDialogError(userMessage || 'Mot de passe incorrect');
      } else {
        closeDialog();
        setError(
          userMessage || 'Impossible de désactiver la double authentification',
        );
      }
    } finally {
      setPending(false);
    }
  };

  const onSelect = (value: boolean) => {
    if (value === enabled || pending) return;
    if (value) void enable();
    else setDisableDialogOpen(true);
  };

  const locked = mandatory || pending;

  return (
    <Card className="mb-6" data-testid="two-factor-settings">
      <CardContent className="p-6">
        <h2 className="text-lg font-semibold mb-2 flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-muted-foreground" />
          Double authentification
        </h2>
        <p className="text-sm text-muted-foreground mb-4">
          {method === 'TOTP'
            ? "À chaque connexion depuis un nouvel appareil, le code affiché par votre application d'authentification vous est demandé en plus du mot de passe."
            : 'À chaque connexion depuis un nouvel appareil, un code à 6 chiffres vous est envoyé par mail en plus du mot de passe.'}{' '}
          L&apos;appareil reste ensuite reconnu quelques heures.
        </p>

        <fieldset disabled={locked} className="space-y-2">
          <legend className="sr-only">Double authentification</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="two-factor"
              checked={enabled}
              onChange={() => onSelect(true)}
              data-testid="two-factor-enabled-radio"
            />
            Activée
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="two-factor"
              checked={!enabled}
              onChange={() => onSelect(false)}
              data-testid="two-factor-disabled-radio"
            />
            Désactivée
          </label>
        </fieldset>

        {mandatory && (
          <p
            className="text-sm text-muted-foreground mt-3"
            data-testid="two-factor-mandatory-note"
          >
            Obligatoire pour les administrateurs.
          </p>
        )}
        {error && (
          <Alert
            variant="destructive"
            className="mt-3"
            data-testid="two-factor-settings-error"
          >
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {mandatory && <TotpSection method={method} onChanged={onChanged} />}
      </CardContent>

      {disableDialogOpen && (
        <Dialog
          title="Désactiver la double authentification"
          onDismiss={closeDialog}
          data-testid="two-factor-disable-dialog"
        >
          <p className="text-sm text-muted-foreground mb-4">
            Votre compte ne sera plus protégé que par votre mot de passe.
          </p>
          <div className="mb-4 space-y-2">
            <Label htmlFor="two-factor-password">
              Confirmez avec votre mot de passe
            </Label>
            <Input
              id="two-factor-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={pending}
              data-testid="two-factor-password-input"
            />
            {dialogError && (
              <p
                className="text-sm text-destructive"
                role="alert"
                data-testid="two-factor-dialog-error"
              >
                {dialogError}
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={closeDialog}
              disabled={pending}
              data-testid="two-factor-cancel-button"
            >
              Annuler
            </Button>
            <Button
              onClick={() => void confirmDisable()}
              disabled={pending || !password}
              data-testid="two-factor-confirm-disable-button"
            >
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Désactiver
            </Button>
          </div>
        </Dialog>
      )}
    </Card>
  );
}
