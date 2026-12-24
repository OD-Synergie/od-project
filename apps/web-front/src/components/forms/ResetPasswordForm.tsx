'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { resetPassword } from '@api/auth.api';
import { resetPasswordSchema } from '@schemas/auth.schema';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

interface ResetPasswordFormProps {
  token: string;
  /** Texte affiché une fois le mot de passe enregistré. */
  successMessage?: string;
  submitLabel?: string;
}

export function ResetPasswordForm({
  token,
  successMessage = 'Mot de passe réinitialisé. Vous pouvez maintenant vous connecter.',
  submitLabel = 'Réinitialiser le mot de passe',
}: ResetPasswordFormProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const fieldErrors: Record<string, string> = {};
    const result = resetPasswordSchema.safeParse({ token, newPassword });
    if (!result.success) {
      result.error.issues.forEach((issue) => {
        if (issue.path[0] === 'newPassword')
          fieldErrors.newPassword = issue.message;
      });
    }
    if (newPassword !== confirmPassword) {
      fieldErrors.confirmPassword = 'Les mots de passe ne correspondent pas';
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setErrors({});
    setServerError('');
    setIsLoading(true);

    try {
      await resetPassword(token, newPassword);
      setSuccess(true);
    } catch (error: unknown) {
      const userMessage =
        (error as { userMessage?: string })?.userMessage ||
        'Échec de la réinitialisation. Réessayez.';
      setServerError(userMessage);
    } finally {
      setIsLoading(false);
    }
  };

  if (success) {
    return (
      <>
        <Alert className="mb-4" data-testid="reset-password-success">
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
        <Link
          href="/login"
          data-testid="reset-password-login-link"
          className={buttonVariants({ className: 'w-full' })}
        >
          Se connecter
        </Link>
      </>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="reset-password-form"
      className="space-y-4"
    >
      {serverError && (
        <Alert variant="destructive" data-testid="reset-password-error-alert">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="reset-password-new">Nouveau mot de passe</Label>
        <Input
          id="reset-password-new"
          name="newPassword"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          disabled={isLoading}
          autoComplete="new-password"
          data-testid="reset-password-new-input"
          className={errors.newPassword ? 'border-red-500' : ''}
        />
        {errors.newPassword && (
          <p className="text-sm text-red-500">{errors.newPassword}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="reset-password-confirm">
          Confirmer le mot de passe
        </Label>
        <Input
          id="reset-password-confirm"
          name="confirmPassword"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={isLoading}
          autoComplete="new-password"
          data-testid="reset-password-confirm-input"
          className={errors.confirmPassword ? 'border-red-500' : ''}
        />
        {errors.confirmPassword && (
          <p className="text-sm text-red-500">{errors.confirmPassword}</p>
        )}
      </div>
      <Button
        type="submit"
        className="w-full mt-2"
        disabled={isLoading}
        data-testid="reset-password-submit-button"
      >
        {isLoading ? 'Enregistrement…' : submitLabel}
      </Button>
    </form>
  );
}
