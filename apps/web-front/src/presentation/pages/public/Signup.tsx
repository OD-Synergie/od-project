import Link from 'next/link';
import { SignupForm } from '@components/forms/SignupForm';

export function Signup() {
  return (
    <div
      className="flex items-center justify-center min-h-screen p-4 sm:p-6"
      data-testid="signup-page"
    >
      <div className="w-full max-w-md">
        <h1
          className="text-2xl font-bold text-center mb-6"
          data-testid="signup-form-title"
        >
          Inscription
        </h1>

        <SignupForm />

        <div className="text-center mt-4">
          <p className="text-sm text-muted-foreground">
            Déjà un compte ?{' '}
            <Link
              href="/login"
              className="text-primary underline"
              data-testid="login-link"
            >
              Se connecter
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
