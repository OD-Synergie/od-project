'use client';

import { useState } from 'react';
import { changePassword } from '@api/auth.api';
import { changePasswordSchema } from '@schemas/auth.schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, Lock } from 'lucide-react';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

type Field = keyof typeof EMPTY;
type FieldErrors = Partial<Record<Field, string>>;

const FIELDS: { name: Field; label: string; autoComplete: string }[] = [
  {
    name: 'currentPassword',
    label: 'Mot de passe actuel',
    autoComplete: 'current-password',
  },
  {
    name: 'newPassword',
    label: 'Nouveau mot de passe',
    autoComplete: 'new-password',
  },
  {
    name: 'confirmPassword',
    label: 'Confirmer le nouveau mot de passe',
    autoComplete: 'new-password',
  },
];

/** Première erreur de chaque champ. */
function validate({ confirmPassword, ...passwords }: typeof EMPTY) {
  const errors: FieldErrors = {};
  const result = changePasswordSchema.safeParse(passwords);
  for (const { path, message } of result.error?.issues ?? []) {
    errors[path[0] as Field] ??= message;
  }
  if (passwords.newPassword !== confirmPassword) {
    errors.confirmPassword = 'Les mots de passe ne correspondent pas';
  }
  return errors;
}

/**
 * Changement de mot de passe dans « Mes infos ». L'actuel est exigé : une
 * session volée ne suffit pas. Les autres appareils sont déconnectés.
 */
export function ChangePasswordSettings() {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);

  const save = async () => {
    setPending(true);
    try {
      await changePassword(values.currentPassword, values.newPassword);
      setValues(EMPTY);
      setSuccess(true);
    } catch (error: unknown) {
      const { errorCode, userMessage } = error as {
        errorCode?: string;
        userMessage?: string;
      };
      if (errorCode === 'INVALID_PASSWORD') {
        setErrors({ currentPassword: userMessage || 'Mot de passe incorrect' });
      } else {
        setServerError(userMessage || 'Impossible de changer le mot de passe');
      }
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const fieldErrors = validate(values);
    setErrors(fieldErrors);
    setServerError(null);
    setSuccess(false);
    if (Object.keys(fieldErrors).length === 0) void save();
  };

  return (
    <Card className="mb-6" data-testid="change-password-settings">
      <CardContent className="p-6">
        <h2 className="text-lg font-semibold mb-2 flex items-center gap-2">
          <Lock className="h-5 w-5 text-muted-foreground" />
          Mot de passe
        </h2>
        <p className="text-sm text-muted-foreground mb-4">
          Changer de mot de passe déconnecte vos autres appareils.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {FIELDS.map(({ name, label, autoComplete }) => (
            <div key={name} className="space-y-2">
              <Label htmlFor={`change-password-${name}`}>{label}</Label>
              <Input
                id={`change-password-${name}`}
                type="password"
                autoComplete={autoComplete}
                value={values[name]}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [name]: e.target.value }))
                }
                disabled={pending}
                aria-invalid={!!errors[name]}
                data-testid={`change-password-${name}-input`}
              />
              {errors[name] && (
                <p
                  className="text-sm text-destructive"
                  role="alert"
                  data-testid={`change-password-${name}-error`}
                >
                  {errors[name]}
                </p>
              )}
            </div>
          ))}

          {serverError && (
            <Alert variant="destructive" data-testid="change-password-error">
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          )}
          {success && (
            <Alert data-testid="change-password-success">
              <AlertDescription>Mot de passe modifié.</AlertDescription>
            </Alert>
          )}

          <Button
            type="submit"
            disabled={pending}
            data-testid="change-password-submit"
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Changer le mot de passe
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
