'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  confirmTotp,
  confirmTotpReplacement,
  startTotp,
  startTotpReplacement,
} from '@api/auth.api';
import { confirmTotpSchema } from '@schemas/auth.schema';
import type { TotpEnrollment } from '@typings/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

/**
 * `enroll` : première activation (mot de passe). `replace` : changement de
 * téléphone (mot de passe et code de l'application ACTUELLE).
 */
export type TotpEnrollmentMode = 'enroll' | 'replace';

interface TotpEnrollmentStepsProps {
  mode: TotpEnrollmentMode;
  /** Application activée (ou remplacée) côté serveur. */
  onDone: () => void;
  /** Bouton « Annuler » des étapes ; absent, il n'est pas affiché. */
  onCancel?: () => void;
}

type Step = { kind: 'confirm' } | { kind: 'scan'; enrollment: TotpEnrollment };

const SIX_DIGITS = /^\d{6}$/;

/** Secret groupé par 4 caractères, plus facile à recopier. */
export function formatSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}

function userMessageOf(err: unknown): string | undefined {
  return (err as { userMessage?: string }).userMessage;
}

/**
 * Activation ou remplacement d'une application d'authentification, en deux
 * étapes : confirmation (mot de passe, plus le code de l'application actuelle
 * pour un remplacement), puis QR code et premier code de la nouvelle
 * application. Le secret n'existe que dans la mémoire de ce composant : il
 * n'est ni stocké ni journalisé, et n'est affiché en texte que sur demande.
 */
export function TotpEnrollmentSteps({
  mode,
  onDone,
  onCancel,
}: TotpEnrollmentStepsProps) {
  const [step, setStep] = useState<Step>({ kind: 'confirm' });
  const [password, setPassword] = useState('');
  const [currentOtp, setCurrentOtp] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const replacing = mode === 'replace';

  const submitConfirm = async () => {
    setError(null);
    setPending(true);
    try {
      const enrollment = replacing
        ? await startTotpReplacement(password, currentOtp)
        : await startTotp(password);
      setPassword('');
      setCurrentOtp('');
      setStep({ kind: 'scan', enrollment });
    } catch (err: unknown) {
      setCurrentOtp('');
      setError(userMessageOf(err) || 'Opération impossible');
    } finally {
      setPending(false);
    }
  };

  const submitCode = async () => {
    const parsed = confirmTotpSchema.safeParse({ otp });
    if (!parsed.success) {
      setError('Saisissez les 6 chiffres affichés par l’application');
      return;
    }
    setError(null);
    setPending(true);
    try {
      if (replacing) await confirmTotpReplacement(parsed.data.otp);
      else await confirmTotp(parsed.data.otp);
      onDone();
    } catch (err: unknown) {
      setOtp('');
      setError(userMessageOf(err) || 'Code incorrect');
      setPending(false);
    }
  };

  if (step.kind === 'scan') {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitCode();
        }}
        className="space-y-4"
      >
        <p className="text-sm text-muted-foreground">
          Scannez ce QR code avec {replacing ? 'la nouvelle' : 'votre'}{' '}
          application, puis saisissez le code à 6 chiffres qu&apos;elle affiche.
        </p>
        <TotpQrCode enrollment={step.enrollment} />
        <CodeField
          id="totp-code"
          label={
            replacing
              ? 'Code de la nouvelle application'
              : "Code de l'application"
          }
          value={otp}
          onChange={setOtp}
          disabled={pending}
        />
        <DialogError message={error} />
        <DialogActions
          pending={pending}
          confirmLabel={replacing ? 'Remplacer' : 'Activer'}
          confirmDisabled={otp.length !== 6}
          onCancel={onCancel}
          testIdPrefix="totp-code"
        />
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submitConfirm();
      }}
      className="space-y-4"
    >
      <p className="text-sm text-muted-foreground">
        {replacing
          ? 'Nouveau téléphone : confirmez avec votre mot de passe et un code de l’application actuelle. Elle reste valable jusqu’à ce que la nouvelle soit activée.'
          : 'La connexion demandera ensuite le code affiché par l’application (Google Authenticator, Aegis, 1Password…).'}
      </p>
      <div className="space-y-2">
        <Label htmlFor="totp-password">Confirmez avec votre mot de passe</Label>
        <Input
          id="totp-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={pending}
          data-testid="totp-password-input"
        />
      </div>
      {replacing && (
        <CodeField
          id="totp-current-code"
          label="Code de l'application actuelle"
          value={currentOtp}
          onChange={setCurrentOtp}
          disabled={pending}
        />
      )}
      <DialogError message={error} />
      <DialogActions
        pending={pending}
        confirmLabel="Continuer"
        confirmDisabled={
          !password || (replacing && !SIX_DIGITS.test(currentOtp))
        }
        onCancel={onCancel}
        testIdPrefix="totp-password"
      />
    </form>
  );
}

function CodeField({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
        disabled={disabled}
        data-testid={`${id}-input`}
      />
    </div>
  );
}

/**
 * QR code de l'URI `otpauth://`, généré dans le navigateur (image `data:`,
 * autorisée par la CSP). Le secret en texte n'apparaît que sur demande.
 */
function TotpQrCode({ enrollment }: { enrollment: TotpEnrollment }) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(enrollment.otpauthUri, { margin: 1, width: 192 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        // Sans QR code, la saisie manuelle du secret reste possible.
        if (!cancelled) setRevealed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enrollment.otpauthUri]);

  const copySecret = async () => {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-3">
      {qrDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- image data: générée localement, rien à optimiser
        <img
          src={qrDataUrl}
          alt="QR code à scanner avec l'application d'authentification"
          width={192}
          height={192}
          data-testid="totp-qr-code"
        />
      ) : (
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      )}
      {revealed ? (
        <div className="w-full space-y-2 text-center">
          <p className="text-sm text-muted-foreground">
            Dans l&apos;application, choisissez « Saisir une clé » et recopiez :
          </p>
          <code
            className="block rounded border px-2 py-1 font-mono text-sm break-all"
            data-testid="totp-secret"
          >
            {formatSecret(enrollment.secret)}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void copySecret()}
            data-testid="totp-secret-copy-button"
          >
            {copied ? 'Clé copiée' : 'Copier la clé'}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => setRevealed(true)}
          data-testid="totp-reveal-secret-button"
        >
          Je ne peux pas scanner le QR code
        </Button>
      )}
    </div>
  );
}

export function DialogError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      className="text-sm text-destructive"
      role="alert"
      data-testid="settings-dialog-error"
    >
      {message}
    </p>
  );
}

export function DialogActions({
  pending,
  confirmLabel,
  confirmDisabled,
  onCancel,
  testIdPrefix,
}: {
  pending: boolean;
  confirmLabel: string;
  confirmDisabled: boolean;
  /** Absent : pas de bouton « Annuler ». */
  onCancel?: () => void;
  testIdPrefix: string;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      {onCancel && (
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={pending}
          data-testid={`${testIdPrefix}-cancel-button`}
        >
          Annuler
        </Button>
      )}
      <Button
        type="submit"
        disabled={pending || confirmDisabled}
        data-testid={`${testIdPrefix}-confirm-button`}
      >
        {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {confirmLabel}
      </Button>
    </div>
  );
}
