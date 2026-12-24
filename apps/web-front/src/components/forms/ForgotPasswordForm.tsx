'use client';

import React, { useState } from 'react';
import { forgotPassword } from '@api/auth.api';
import { forgotPasswordSchema } from '@schemas/auth.schema';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

/**
 * Anti-énumération : le back répond identiquement que l'email existe, soit
 * inconnu, soit throttlé (no-op silencieux). On affiche donc toujours le même
 * message de confirmation, y compris si l'appel API échoue (cf. `handleResend`
 * dans LoginForm pour le même pattern côté vérification d'email).
 */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const result = forgotPasswordSchema.safeParse({ email });
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};

      result.error.issues.forEach((issue) => {
        if (issue.path[0]) {
          fieldErrors[issue.path[0] as string] = issue.message;
        }
      });
      setErrors(fieldErrors);

      return;
    }

    setErrors({});
    setIsLoading(true);

    try {
      await forgotPassword(email);
    } catch {
      // Anti-énumération : on ne distingue pas un succès d'un échec réseau,
      // le message affiché reste identique dans tous les cas.
    } finally {
      setIsLoading(false);
      setSubmitted(true);
    }
  };

  if (submitted) {
    return (
      <Alert data-testid="forgot-password-confirmation">
        <AlertDescription>
          Si cette adresse correspond à un compte, un lien de réinitialisation
          vous a été envoyé. Il est valable 1 heure : tant qu'il n'a pas expiré,
          une nouvelle demande n'en envoie pas d'autre.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="forgot-password-form"
      className="space-y-4"
    >
      <div className="space-y-2">
        <Label htmlFor="forgot-password-email">Email</Label>
        <Input
          id="forgot-password-email"
          name="email"
          type="text"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isLoading}
          autoComplete="email"
          data-testid="forgot-password-email-input"
          className={errors.email ? 'border-red-500' : ''}
        />
        {errors.email && <p className="text-sm text-red-500">{errors.email}</p>}
      </div>
      <Button
        type="submit"
        className="w-full mt-2"
        disabled={isLoading}
        data-testid="forgot-password-submit-button"
      >
        {isLoading ? 'Envoi…' : 'Envoyer le lien de réinitialisation'}
      </Button>
    </form>
  );
}
