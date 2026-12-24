'use client';

import Link from 'next/link';
import { LoginForm } from '@components/forms/LoginForm';

export function Login() {
  return (
    <div
      className="flex items-center justify-center min-h-screen p-4 sm:p-6"
      data-testid="login-page"
    >
      <div className="w-full max-w-md">
        <h1
          className="text-2xl font-bold text-center mb-6"
          data-testid="login-form-title"
        >
          Connexion
        </h1>

        <LoginForm />

        <div className="text-center mt-4">
          <Link
            href="/forgot-password"
            className="text-sm text-primary underline"
            data-testid="forgot-password-link"
          >
            Mot de passe oublié ?
          </Link>
        </div>

        <div className="text-center mt-2">
          <p className="text-sm text-muted-foreground">
            Pas encore de compte ?{' '}
            <Link
              href="/signup"
              className="text-primary underline"
              data-testid="signup-link"
            >
              S'inscrire
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
