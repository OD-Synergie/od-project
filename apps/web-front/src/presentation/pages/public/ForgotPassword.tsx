'use client';

import Link from 'next/link';
import { ForgotPasswordForm } from '@components/forms/ForgotPasswordForm';

export function ForgotPassword() {
  return (
    <div
      className="flex items-center justify-center min-h-screen p-4 sm:p-6"
      data-testid="forgot-password-page"
    >
      <div className="w-full max-w-md">
        <h1
          className="text-2xl font-bold text-center mb-6"
          data-testid="forgot-password-title"
        >
          Mot de passe oublié
        </h1>
        <p className="text-sm text-muted-foreground text-center mb-6">
          Indiquez votre email pour recevoir un lien de réinitialisation.
        </p>

        <ForgotPasswordForm />

        <div className="text-center mt-4">
          <Link
            href="/login"
            className="text-sm text-primary underline"
            data-testid="back-to-login-link"
          >
            Retour à la connexion
          </Link>
        </div>
      </div>
    </div>
  );
}
