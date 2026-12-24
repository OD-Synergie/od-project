'use client';

import { useHashParam } from '@hooks/useHashParam';
import { AdminInvitationForm } from '@/components/forms/AdminInvitationForm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';

/**
 * URL : `/admin-invitation#email=…` (cf. UserAdminInvitationHandler). L'adresse
 * est dans le fragment, jamais envoyé au serveur.
 */
export function AdminInvitation() {
  const email = useHashParam('email');

  return (
    <div
      className="flex justify-center items-center min-h-[60vh] p-4 sm:p-6"
      data-testid="admin-invitation-page"
    >
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Activer mon compte administrateur</CardTitle>
        </CardHeader>
        <CardContent>
          {email === undefined ? null : email ? (
            <AdminInvitationForm email={email} />
          ) : (
            <Alert variant="destructive" data-testid="admin-invitation-missing">
              <AlertDescription>
                Lien incomplet : ouvrez le lien reçu par mail.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
