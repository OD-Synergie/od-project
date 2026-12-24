'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getMyInfos, deleteUser } from '@api/users.api';
import { useAuth } from '@hooks/useAuth';
import { ME_QUERY_KEY } from '@providers/AuthProvider';
import { ChangePasswordSettings } from './ChangePasswordSettings';
import { TwoFactorSettings } from './TwoFactorSettings';
import { Role } from '@typings/auth';
import { formatBirthdate } from '@od-project/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Dialog } from '@/components/ui/dialog';
import {
  User,
  Mail,
  ShieldCheck,
  Cake,
  Users,
  Trash2,
  Loader2,
} from 'lucide-react';

/**
 * Clé de query partagée pour le profil utilisateur étendu (`/auth/me`).
 * Distincte de ['auth', 'me'] car endpoints différents (un pour l'auth, l'autre pour les infos profil).
 */
export const USER_INFOS_QUERY_KEY = ['user', 'infos'] as const;

/**
 * Erreurs de suppression affichées dans le dialogue (l'utilisateur peut corriger
 * ou comprendre sans perdre le dialogue). Discriminées par `errorCode`, jamais
 * par le texte du message.
 */
const DELETE_DIALOG_ERROR_CODES = [
  'INVALID_PASSWORD',
  'LAST_ADMIN',
  'LAST_SUPER_ADMIN',
];

export function UserInfos() {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { logout } = useAuth();
  const queryClient = useQueryClient();

  /** Après un changement du second facteur : recharge le profil. */
  const reloadProfile = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: USER_INFOS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
    ]);
  };

  // meta.silent : on gère l'erreur localement (Alert dans la page)
  const infosQuery = useQuery({
    queryKey: USER_INFOS_QUERY_KEY,
    queryFn: getMyInfos,
    meta: { silent: true },
  });

  const closeDeleteDialog = () => {
    setDeleteDialogOpen(false);
    setPassword('');
    setDialogError(null);
  };

  const deleteMutation = useMutation({
    mutationFn: ({ userId, password }: { userId: string; password: string }) =>
      deleteUser(userId, password),
    onSuccess: async () => {
      await logout();
    },
    onError: (err: { errorCode?: string; userMessage?: string }) => {
      if (err.errorCode && DELETE_DIALOG_ERROR_CODES.includes(err.errorCode)) {
        setDialogError(err.userMessage || 'Suppression impossible');
        return;
      }
      setError('Impossible de supprimer votre compte');
      closeDeleteDialog();
    },
  });

  const handleDeleteConfirm = () => {
    if (!infosQuery.data?.user || !password) return;
    setDialogError(null);
    deleteMutation.mutate({ userId: infosQuery.data.user.id, password });
  };

  if (infosQuery.isLoading) {
    return (
      <div
        className="flex justify-center items-center min-h-[400px]"
        data-testid="loading-spinner"
      >
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (infosQuery.isError || error) {
    return (
      <div className="p-6">
        <Alert variant="destructive" data-testid="error-alert">
          <AlertDescription>
            {error || 'Impossible de charger vos informations'}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const userProfile = infosQuery.data?.user;

  if (!userProfile) {
    return (
      <div className="p-6">
        <Alert>
          <AlertDescription>Aucune information disponible</AlertDescription>
        </Alert>
      </div>
    );
  }

  const deleting = deleteMutation.isPending;

  return (
    <div className="p-4 sm:p-6 max-w-2xl mx-auto" data-testid="userinfos-page">
      <h1 className="text-2xl font-bold mb-6">Mes Informations</h1>

      <Card className="mb-6">
        <CardContent className="p-6">
          <h2 className="text-lg font-semibold mb-4">
            Informations personnelles
          </h2>

          <div className="space-y-4">
            <div className="flex items-start gap-3" data-testid="user-fullname">
              <User className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Nom complet</p>
                <p>
                  {userProfile.firstName} {userProfile.lastName}
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3" data-testid="user-email">
              <Mail className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                <p>{userProfile.email}</p>
              </div>
            </div>

            <Separator />

            <div className="flex items-start gap-3" data-testid="user-role">
              <ShieldCheck className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Rôle</p>
                <span
                  className={`inline-block mt-1 text-xs px-2 py-0.5 rounded-full ${userProfile.role === Role.ADMIN ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}
                >
                  {userProfile.role}
                </span>
              </div>
            </div>

            {userProfile.userInfos && (
              <>
                <Separator />

                <div
                  className="flex items-start gap-3"
                  data-testid="user-gender"
                >
                  <Users className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground">Genre</p>
                    <p>
                      {userProfile.userInfos.gender === 'MALE'
                        ? 'Homme'
                        : 'Femme'}
                    </p>
                  </div>
                </div>

                <Separator />

                <div
                  className="flex items-start gap-3"
                  data-testid="user-birthdate"
                >
                  <Cake className="h-5 w-5 text-muted-foreground mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Date de naissance
                    </p>
                    <p>{formatBirthdate(userProfile.userInfos.birthdate)}</p>
                  </div>
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <ChangePasswordSettings />

      <TwoFactorSettings
        enabled={userProfile.twoFactorEnabled ?? false}
        mandatory={userProfile.twoFactorMandatory ?? false}
        method={userProfile.twoFactorMethod}
        onChanged={reloadProfile}
      />

      <Card className="border-destructive">
        <CardContent className="p-6">
          <p className="text-sm text-muted-foreground mb-4">
            La suppression de votre compte est irréversible. Toutes vos données
            seront définitivement supprimées.
          </p>
          <Button
            variant="outline"
            className="text-destructive border-destructive hover:bg-destructive hover:text-destructive-foreground"
            onClick={() => setDeleteDialogOpen(true)}
            data-testid="delete-account-button"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Supprimer mon compte
          </Button>
        </CardContent>
      </Card>

      {/* Dialog de confirmation */}
      {deleteDialogOpen && (
        <Dialog
          title="Confirmer la suppression"
          onDismiss={closeDeleteDialog}
          data-testid="delete-confirmation-dialog"
        >
          <p className="text-sm text-muted-foreground mb-4">
            Êtes-vous sûr de vouloir supprimer votre compte ? Cette action est
            irréversible et toutes vos données seront définitivement perdues.
          </p>
          <div className="mb-4 space-y-2">
            <Label htmlFor="delete-password">
              Confirmez avec votre mot de passe
            </Label>
            <Input
              id="delete-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={deleting}
              data-testid="delete-password-input"
            />
            {dialogError && (
              <p
                className="text-sm text-destructive"
                role="alert"
                data-testid="delete-error"
              >
                {dialogError}
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={closeDeleteDialog}
              disabled={deleting}
              data-testid="cancel-delete-button"
            >
              Annuler
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteConfirm}
              disabled={deleting || !password}
              data-testid="confirm-delete-button"
            >
              {deleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Suppression...
                </>
              ) : (
                <>
                  <Trash2 className="mr-2 h-4 w-4" />
                  Supprimer définitivement
                </>
              )}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
