'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useHashParam } from '@hooks/useHashParam';
import { verifyEmailCode, resendVerification } from '@api/auth.api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Status = 'idle' | 'submitting' | 'success';
type ResendStatus = 'idle' | 'sending' | 'sent';

const CODE_PATTERN = /^\d{6}$/;

/**
 * Page de vérification d'email par CODE à 6 chiffres (même mécanisme que le mobile).
 *
 * URL : `/verify-email#email=<adresse>` (depuis le signup ou le bloc « email non
 * vérifié » du login). L'adresse est dans le fragment : jamais envoyée au
 * serveur, donc absente des journaux d'accès. Sans `email`, l'utilisateur le
 * saisit.
 *
 * - Le code est valable 5 minutes, 3 essais maximum : au-delà il faut en demander
 *   un nouveau (« Renvoyer un nouveau code », 1 demande/min côté back).
 * - Les erreurs affichent le `userMessage` du back (jamais de branche sur le texte).
 * - Le renvoi affiche toujours la même confirmation : le back est anti-énumération.
 */
export function VerifyEmail() {
  const emailFromLink = useHashParam('email');
  // Le fragment préremplit le champ tant que l'utilisateur n'y a rien saisi.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const email = typedEmail ?? emailFromLink ?? '';
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');
  const [resendStatus, setResendStatus] = useState<ResendStatus>('idle');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email) {
      setError("L'email est requis.");
      return;
    }
    if (!CODE_PATTERN.test(code)) {
      setError('Le code contient 6 chiffres.');
      return;
    }
    setStatus('submitting');
    try {
      await verifyEmailCode(email, code);
      setStatus('success');
    } catch (err: unknown) {
      const userMessage = (err as { userMessage?: string })?.userMessage;
      setError(
        userMessage ||
          'Ce code est invalide ou expiré. Demandez un nouveau code.',
      );
      setCode('');
      setStatus('idle');
    }
  };

  const handleResend = async () => {
    if (!email) {
      setError("L'email est requis.");
      return;
    }
    setError('');
    setResendStatus('sending');
    try {
      await resendVerification(email);
      setResendStatus('sent');
    } catch (err: unknown) {
      const userMessage = (err as { userMessage?: string })?.userMessage;
      setError(
        userMessage ||
          "Impossible d'envoyer le code. Réessayez dans un instant.",
      );
      setResendStatus('idle');
    }
  };

  return (
    <div
      className="flex items-center justify-center min-h-screen p-4 sm:p-6"
      data-testid="verify-email-page"
    >
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold text-center mb-6">
          Vérification d'email
        </h1>

        {status === 'success' ? (
          <div className="text-center">
            <Alert className="mb-4" data-testid="verify-email-success">
              <AlertDescription>
                Compte activé. Vous pouvez maintenant vous connecter.
              </AlertDescription>
            </Alert>
            <Link
              href="/login"
              data-testid="verify-email-login-link"
              className={buttonVariants({ className: 'w-full' })}
            >
              Se connecter
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Alert data-testid="verify-email-info">
              <AlertDescription>
                {emailFromLink
                  ? `Un code à 6 chiffres a été envoyé à ${emailFromLink}. `
                  : 'Saisissez votre email et le code à 6 chiffres reçu. '}
                Il est valable 5 minutes.
              </AlertDescription>
            </Alert>

            {error && (
              <Alert variant="destructive" data-testid="verify-email-error">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {emailFromLink === null && (
              <div className="space-y-2">
                <Label htmlFor="verify-email-email">Email</Label>
                <Input
                  id="verify-email-email"
                  type="email"
                  value={email}
                  onChange={(e) => setTypedEmail(e.target.value)}
                  autoComplete="email"
                  data-testid="verify-email-email-input"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="verify-email-code">Code de vérification</Label>
              <Input
                id="verify-email-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                disabled={status === 'submitting'}
                data-testid="verify-email-code-input"
              />
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={status === 'submitting'}
              data-testid="verify-email-submit-button"
            >
              {status === 'submitting' ? 'Vérification…' : 'Valider'}
            </Button>

            {resendStatus === 'sent' ? (
              <p
                className="text-sm text-muted-foreground text-center"
                data-testid="resend-verification-code-confirmation"
              >
                Si cette adresse correspond à un compte non vérifié, un nouveau
                code a été envoyé (une demande par minute).
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={resendStatus === 'sending'}
                onClick={handleResend}
                data-testid="resend-verification-code-button"
              >
                {resendStatus === 'sending'
                  ? 'Envoi…'
                  : 'Renvoyer un nouveau code'}
              </Button>
            )}

            <div className="text-center">
              <Link
                href="/login"
                data-testid="verify-email-back-link"
                className="text-sm text-primary underline"
              >
                Retour à la connexion
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
