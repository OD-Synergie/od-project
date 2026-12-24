'use client';

import Link from 'next/link';
import { useHashParam } from '@hooks/useHashParam';
import { ResetPasswordForm } from '@components/forms/ResetPasswordForm';
import { Alert, AlertDescription } from '@/components/ui/alert';

/**
 * Page de réinitialisation de mot de passe — landing du lien envoyé par mail.
 *
 * URL : `/reset-password#token=<plaintext>` (cf. UserPasswordResetHandler). Le
 * jeton est dans le fragment : jamais envoyé au serveur, donc absent des
 * journaux d'accès. Pas d'écran mobile natif : le lien reçu sur téléphone
 * ouvre ce même front web.
 */
export function ResetPassword() {
  const token = useHashParam('token');

  return (
    <div
      className="flex items-center justify-center min-h-screen p-4 sm:p-6"
      data-testid="reset-password-page"
    >
      <div className="w-full max-w-md">
        <h1
          className="text-2xl font-bold text-center mb-6"
          data-testid="reset-password-title"
        >
          Réinitialiser le mot de passe
        </h1>

        {token === undefined ? null : token ? (
          <ResetPasswordForm token={token} />
        ) : (
          <>
            <Alert
              variant="destructive"
              className="mb-4"
              data-testid="reset-password-missing"
            >
              <AlertDescription>
                Aucun token fourni. Le lien semble incomplet.
              </AlertDescription>
            </Alert>
            <div className="text-center">
              <Link
                href="/forgot-password"
                className="text-sm text-primary underline"
                data-testid="request-new-link"
              >
                Demander un nouveau lien
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
