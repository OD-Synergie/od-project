'use client';

import React, { useState } from 'react';
import {
  resendAdminInvitationCode,
  verifyAdminInvitationCode,
} from '@api/auth.api';
import { ResetPasswordForm } from '@/components/forms/ResetPasswordForm';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

/**
 * Activation d'un compte admin en deux temps : le code reçu par mail, puis le
 * choix du mot de passe.
 */
export function AdminInvitationForm({ email }: { email: string }) {
  const [code, setCode] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInfo('');
    if (!/^\d{6}$/.test(code)) {
      setError('Le code comporte 6 chiffres');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      setToken(await verifyAdminInvitationCode(email, code));
    } catch {
      setError('Code invalide ou expiré. Demandez un nouveau code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setInfo('');
    try {
      await resendAdminInvitationCode(email);
      setInfo(
        'Si une invitation est en attente pour cette adresse, un nouveau code vient d’être envoyé.',
      );
    } catch {
      setError('Envoi impossible pour le moment. Réessayez dans une minute.');
    }
  };

  if (token) {
    return (
      <ResetPasswordForm
        token={token}
        submitLabel="Définir mon mot de passe"
        successMessage="Votre compte est activé. Vous pouvez maintenant vous connecter."
      />
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="admin-invitation-form"
      className="space-y-4"
    >
      {error && (
        <Alert variant="destructive" data-testid="admin-invitation-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {info && (
        <Alert data-testid="admin-invitation-info">
          <AlertDescription>{info}</AlertDescription>
        </Alert>
      )}
      <p className="text-sm text-muted-foreground">
        Saisissez le code envoyé à <strong>{email}</strong>.
      </p>
      <div className="space-y-2">
        <Label htmlFor="admin-invitation-code">Code à 6 chiffres</Label>
        <Input
          id="admin-invitation-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.trim())}
          disabled={isLoading}
          data-testid="admin-invitation-code-input"
        />
      </div>
      <Button
        type="submit"
        className="w-full"
        disabled={isLoading}
        data-testid="admin-invitation-submit-button"
      >
        {isLoading ? 'Vérification…' : 'Valider le code'}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        onClick={handleResend}
        data-testid="admin-invitation-resend-button"
      >
        Renvoyer un code
      </Button>
    </form>
  );
}
