'use client';

import { useRouter } from 'next/navigation';
import { useAuth } from '@hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ShieldCheck } from 'lucide-react';
import { TotpEnrollmentSteps } from '@pages/user/TotpEnrollmentSteps';

/**
 * Activation obligatoire de l'application d'authentification d'un
 * administrateur (première connexion, ou TOTP réinitialisé). `AuthGuard` y
 * envoie tant que `/me` répond `totpEnrollmentRequired` ; l'API refuse
 * d'ici là toute route d'administration (`TOTP_ENROLLMENT_REQUIRED`).
 */
export function TotpSetupPage() {
  const { refresh, logout } = useAuth();
  const router = useRouter();

  const done = async () => {
    await refresh();
    router.replace('/admin');
  };

  const leave = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <div className="p-4 sm:p-6 max-w-md mx-auto" data-testid="totp-setup-page">
      <Card>
        <CardContent className="pt-6 space-y-4">
          <h1 className="text-xl font-bold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Application d&apos;authentification
          </h1>
          <p className="text-sm" data-testid="totp-setup-intro">
            Un compte administrateur doit être protégé par une application
            d&apos;authentification. Activez-la pour accéder à
            l&apos;administration : la connexion demandera ensuite son code, au
            lieu d&apos;un code par mail.
          </p>
          <TotpEnrollmentSteps mode="enroll" onDone={() => void done()} />
          <div className="border-t pt-3 text-center">
            <Button
              variant="link"
              size="sm"
              onClick={() => void leave()}
              data-testid="totp-setup-logout-button"
            >
              Se déconnecter
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
