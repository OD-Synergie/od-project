'use client';

import React, { useState } from 'react';
import { verifyTwoFactor, resendTwoFactor } from '@api/auth.api';
import { verifyTwoFactorSchema } from '@schemas/auth.schema';
import type { CodeDelivery, TwoFactorMethod } from '@typings/auth';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface TwoFactorCodeFormProps {
  /** Jeton de défi rendu par POST /auth/login (gardé en mémoire uniquement). */
  challengeToken: string;
  /** Code parti par mail, ou à lire dans l'application d'authentification. */
  method: TwoFactorMethod;
  /** Méthode EMAIL : ce qui s'est passé au login (défaut : code envoyé). */
  codeDelivery?: CodeDelivery;
  /** Appelé une fois la session ouverte (le parent charge le profil et redirige). */
  onSuccess: () => Promise<void>;
  /** Retour au formulaire de mot de passe (jeton expiré, autre compte…). */
  onRestart: () => void;
  /**
   * Trop d'échecs du TOTP : le compte est passé en récupération de connexion,
   * un code est parti par mail. Le parent ouvre le formulaire de récupération.
   */
  onRecoveryRequired: (message: string) => void;
}

const EMAIL_INFO: Record<CodeDelivery, string> = {
  sent: 'Un code de connexion vient de vous être envoyé par mail. Il est valable 5 minutes.',
  'already-sent':
    'Un code vous a déjà été envoyé par mail il y a moins de 5 minutes : saisissez-le, ou demandez-en un nouveau.',
  'quota-reached':
    "Trop de codes ont été envoyés aujourd'hui pour ce compte : aucun nouveau code n'est parti. Réessayez plus tard, ou réinitialisez votre mot de passe.",
};

const TOTP_INFO =
  "Saisissez le code à 6 chiffres affiché par votre application d'authentification. Téléphone perdu : demandez à un super administrateur de réinitialiser votre application.";

/**
 * Seconde étape de la connexion : code reçu par mail, ou code de
 * l'application d'authentification pour un administrateur en TOTP. Le jeton de défi n'est jamais écrit dans l'URL ni dans le stockage
 * du navigateur : recharger la page ramène au mot de passe.
 */
export function TwoFactorCodeForm({
  challengeToken,
  method,
  codeDelivery = 'sent',
  onSuccess,
  onRestart,
  onRecoveryRequired,
}: TwoFactorCodeFormProps) {
  const quotaReached = method === 'EMAIL' && codeDelivery === 'quota-reached';
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [resendStatus, setResendStatus] = useState<'idle' | 'sending' | 'sent'>(
    'idle',
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const result = verifyTwoFactorSchema.safeParse({ challengeToken, otp });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Code invalide');
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      await verifyTwoFactor(challengeToken, result.data.otp);
      await onSuccess();
    } catch (err: unknown) {
      const { userMessage, errorCode } = err as {
        userMessage?: string;
        errorCode?: string;
      };
      if (errorCode === 'LOGIN_RECOVERY_REQUIRED') {
        onRecoveryRequired(userMessage || 'Trop de codes incorrects.');
        return;
      }
      setError(userMessage || 'Code invalide ou expiré.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setResendStatus('sending');
    try {
      await resendTwoFactor(challengeToken);
    } catch {
      // Ignoré : l'écran confirme de la même façon qu'un code parte ou non.
    } finally {
      // Réponse identique qu'un code parte ou non (plafond, délai d'une minute).
      setResendStatus('sent');
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="two-factor-form"
      className="space-y-4"
    >
      <Alert
        variant={quotaReached ? 'destructive' : 'default'}
        data-testid="two-factor-info"
      >
        <AlertDescription>
          {method === 'TOTP' ? TOTP_INFO : EMAIL_INFO[codeDelivery]}
        </AlertDescription>
      </Alert>
      {error && (
        <Alert variant="destructive" data-testid="two-factor-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="two-factor-code">Code de connexion</Label>
        <Input
          id="two-factor-code"
          name="otp"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={otp}
          onChange={(e) => setOtp(e.target.value.trim())}
          disabled={isLoading}
          data-testid="two-factor-code-input"
        />
      </div>
      <Button
        type="submit"
        className="w-full"
        disabled={isLoading}
        data-testid="two-factor-submit-button"
      >
        {isLoading ? 'Vérification...' : 'Valider le code'}
      </Button>
      {method === 'EMAIL' &&
        !quotaReached &&
        (resendStatus === 'sent' ? (
          <p
            className="text-sm text-muted-foreground"
            data-testid="two-factor-resend-confirmation"
          >
            Si un nouvel envoi était possible, un code vient de partir.
          </p>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={resendStatus === 'sending'}
            onClick={handleResend}
            data-testid="two-factor-resend-button"
          >
            {resendStatus === 'sending' ? 'Envoi…' : 'Renvoyer un code'}
          </Button>
        ))}
      <Button
        type="button"
        variant="ghost"
        className="w-full"
        onClick={onRestart}
        data-testid="two-factor-restart-button"
      >
        Revenir au mot de passe
      </Button>
    </form>
  );
}
