'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { signin, loginWithCode, resendLoginCode } from '@api/auth.api';
import { useAuth } from '@hooks/useAuth';
import { useRouter } from 'next/navigation';
import { useError } from '@hooks/useError';
import { loginSchema, loginWithCodeSchema } from '@schemas/auth.schema';
import { Role, type CodeDelivery, type TwoFactorMethod } from '@typings/auth';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { TwoFactorCodeForm } from './TwoFactorCodeForm';

interface LoginFormProps {
  /** Pré-remplit le champ email (utilisé après signup pour faciliter le retour). */
  initialEmail?: string;
}

export function LoginForm({ initialEmail }: LoginFormProps = {}) {
  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string>('');
  const [emailNotVerified, setEmailNotVerified] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Récupération de connexion par code (compte isBlocked après trop d'échecs
  // de mot de passe, cf. LOGIN_RECOVERY_REQUIRED). Une fois ce mode actif, le
  // mot de passe n'est plus vérifié côté back : seul le code fait foi.
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [isOtpLoading, setIsOtpLoading] = useState(false);
  const [resendCodeStatus, setResendCodeStatus] = useState<
    'idle' | 'sending' | 'sent'
  >('idle');
  // Second facteur : mot de passe correct, code par mail ou application
  // d'authentification. Le jeton de défi reste en mémoire (jamais dans l'URL
  // ni le stockage).
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [twoFactorMethod, setTwoFactorMethod] =
    useState<TwoFactorMethod>('EMAIL');
  const [codeDelivery, setCodeDelivery] = useState<CodeDelivery>('sent');
  // Message d'information affiché au-dessus du formulaire de mot de passe.
  const [infoMessage, setInfoMessage] = useState('');
  const { refresh } = useAuth();
  const router = useRouter();
  const { handleError } = useError();

  /** Session ouverte : charge le profil puis redirige selon le rôle. */
  const redirectAfterLogin = async () => {
    const user = await refresh();
    if (user) {
      router.push(user.role === Role.ADMIN ? '/admin' : '/home');
    } else {
      handleError('Erreur lors de la connexion');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const result = loginSchema.safeParse({ email, password });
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
    setServerError('');
    setEmailNotVerified(false);
    setInfoMessage('');
    setIsLoading(true);

    try {
      const response = await signin({ email, password });
      if (response.twoFactorRequired) {
        setChallengeToken(response.challengeToken);
        setTwoFactorMethod(response.method);
        setCodeDelivery(response.codeDelivery ?? 'sent');
        return;
      }
      await redirectAfterLogin();
    } catch (error: unknown) {
      const err = error as { userMessage?: string; errorCode?: string };
      const userMessage = err?.userMessage || 'Échec de la connexion.';
      setServerError(userMessage);
      if (err?.errorCode === 'LOGIN_RECOVERY_REQUIRED') {
        setRecoveryRequired(true);
      } else if (err?.errorCode === 'EMAIL_NOT_VERIFIED') {
        setEmailNotVerified(true);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const result = loginWithCodeSchema.safeParse({ email, otp });
    if (!result.success) {
      setOtpError(result.error.issues[0]?.message ?? 'Code invalide');
      return;
    }

    setOtpError('');
    setIsOtpLoading(true);

    try {
      const response = await loginWithCode(email, otp);
      if (response.passwordLoginRequired) {
        // Compte protégé par le second facteur : le code a seulement débloqué
        // le compte, reconnexion par mot de passe puis code.
        setRecoveryRequired(false);
        setOtp('');
        setPassword('');
        setServerError('');
        setInfoMessage(
          'Votre compte est débloqué. Reconnectez-vous avec votre mot de passe.',
        );
        return;
      }
      await redirectAfterLogin();
    } catch (error: unknown) {
      const err = error as { userMessage?: string };
      setOtpError(err?.userMessage || 'Code invalide ou expiré.');
    } finally {
      setIsOtpLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!email) return;
    setResendCodeStatus('sending');
    try {
      await resendLoginCode(email);
    } catch {
      // Ignoré : même confirmation qu'un code parte ou non.
    } finally {
      // Même contrat anti-énumération que handleResend.
      setResendCodeStatus('sent');
    }
  };

  if (challengeToken) {
    return (
      <TwoFactorCodeForm
        challengeToken={challengeToken}
        method={twoFactorMethod}
        codeDelivery={codeDelivery}
        onSuccess={redirectAfterLogin}
        onRestart={() => {
          setChallengeToken(null);
          setPassword('');
        }}
        onRecoveryRequired={(message) => {
          // Trop d'échecs du TOTP : compte bloqué, un code de récupération
          // est parti par mail (même écran qu'après trop de mots de passe).
          setChallengeToken(null);
          setPassword('');
          setServerError(message);
          setRecoveryRequired(true);
        }}
      />
    );
  }

  if (recoveryRequired) {
    return (
      <form
        onSubmit={handleOtpSubmit}
        data-testid="login-recovery-code-form"
        className="space-y-4"
      >
        <Alert data-testid="login-recovery-required-alert">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
        {otpError && (
          <Alert
            variant="destructive"
            data-testid="login-recovery-code-error-alert"
          >
            <AlertDescription>{otpError}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-2">
          <Label htmlFor="login-recovery-code">Code de connexion</Label>
          <Input
            id="login-recovery-code"
            name="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            disabled={isOtpLoading}
            data-testid="login-recovery-code-input"
          />
        </div>
        <Button
          type="submit"
          className="w-full"
          disabled={isOtpLoading}
          data-testid="login-recovery-code-submit-button"
        >
          {isOtpLoading ? 'Connexion...' : 'Se connecter avec le code'}
        </Button>
        {resendCodeStatus === 'sent' ? (
          <p
            className="text-sm text-muted-foreground"
            data-testid="resend-login-code-confirmation"
          >
            Si votre compte est en attente, un nouveau code a été envoyé.
          </p>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={resendCodeStatus === 'sending'}
            onClick={handleResendCode}
            data-testid="resend-login-code-button"
          >
            {resendCodeStatus === 'sending' ? 'Envoi…' : 'Renvoyer le code'}
          </Button>
        )}
      </form>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="login-form"
      className="space-y-4"
    >
      {infoMessage && (
        <Alert data-testid="login-info-alert">
          <AlertDescription>{infoMessage}</AlertDescription>
        </Alert>
      )}
      {serverError && (
        <Alert variant="destructive" data-testid="login-error-alert">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      )}
      {emailNotVerified && (
        <div
          className="rounded-md border border-input bg-muted/30 p-3 space-y-2"
          data-testid="email-not-verified-block"
        >
          <p className="text-sm">
            Saisissez le code à 6 chiffres reçu par mail (valable 5 minutes), ou
            demandez-en un nouveau.
          </p>
          <Link
            href={`/verify-email#email=${encodeURIComponent(email)}`}
            className={buttonVariants({
              variant: 'outline',
              className: 'w-full',
            })}
            data-testid="email-not-verified-verify-link"
          >
            Vérifier mon email
          </Link>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="login-email">Email</Label>
        <Input
          id="login-email"
          name="email"
          type="text"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isLoading}
          autoComplete="email"
          data-testid="login-email-input"
          className={errors.email ? 'border-red-500' : ''}
        />
        {errors.email && <p className="text-sm text-red-500">{errors.email}</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="login-password">Mot de passe</Label>
        <Input
          id="login-password"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isLoading}
          autoComplete="current-password"
          data-testid="login-password-input"
          className={errors.password ? 'border-red-500' : ''}
        />
        {errors.password && (
          <p className="text-sm text-red-500">{errors.password}</p>
        )}
      </div>
      <Button
        type="submit"
        className="w-full mt-2"
        disabled={isLoading}
        data-testid="login-submit-button"
      >
        {isLoading ? 'Connexion...' : 'Se connecter'}
      </Button>
    </form>
  );
}
