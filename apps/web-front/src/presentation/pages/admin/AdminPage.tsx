'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getAllAdmins,
  createAdmin,
  unblockUser,
  resendAdminInvitation,
  resetAdminTotp,
  revokeAdmin,
  Admin,
} from '@api/admin.api';
import { useAuth } from '@hooks/useAuth';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createAdminSchema, CreateAdminFormData } from '@schemas/auth.schema';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { Dialog } from '@/components/ui/dialog';
import { Plus, ShieldCheck, Loader2 } from 'lucide-react';
import {
  AdminActions,
  AdminBadges,
  ConfirmAdminDialog,
  rightsOn,
} from './AdminParts';

/**
 * Clé de query partagée pour la liste des admins.
 * Exportée pour pouvoir l'invalider depuis d'autres composants si nécessaire.
 */
export const ADMIN_USERS_QUERY_KEY = ['admin', 'users'] as const;

/** Action irréversible en attente de confirmation. */
type PendingAction = { kind: 'reset-totp' | 'revoke'; admin: Admin } | null;

function messageOf(err: unknown, fallback: string): string {
  const e = err as {
    userMessage?: string;
    response?: { data?: { userMessage?: string; message?: string } };
  };
  return (
    e.userMessage ||
    e.response?.data?.userMessage ||
    e.response?.data?.message ||
    fallback
  );
}

function StatusBadge({ admin }: { admin: Admin }) {
  if (admin.invitationPending) {
    return (
      <span
        className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800"
        data-testid="admin-status-pending"
      >
        Invitation en attente
      </span>
    );
  }
  if (admin.isBlocked) {
    return (
      <span
        className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700"
        data-testid="admin-status-blocked"
      >
        Bloqué
      </span>
    );
  }
  return (
    <span
      className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700"
      data-testid="admin-status-active"
    >
      Actif
    </span>
  );
}

/**
 * Panel des administrateurs. Un super admin crée, réinvite, débloque, révoque
 * les admins et réinitialise leur TOTP (jamais sur un super admin ni sur
 * lui-même) ; un admin simple le voit en lecture seule. L'API applique les
 * mêmes règles (`SUPER_ADMIN_REQUIRED`, `CANNOT_ACT_ON_SUPER_ADMIN`).
 */
export function AdminPage() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Mot de passe de l'administrateur qui crée (jamais celui du nouvel admin).
  const [actorPassword, setActorPassword] = useState('');
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.isSuperAdmin === true;

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<CreateAdminFormData>({
    resolver: zodResolver(createAdminSchema),
  });

  // Liste des admins
  // meta.silent : on gère l'erreur localement (Alert dans la page) au lieu de naviguer vers /error
  const adminsQuery = useQuery<Admin[]>({
    queryKey: ADMIN_USERS_QUERY_KEY,
    queryFn: getAllAdmins,
    meta: { silent: true },
  });
  const refreshList = () =>
    queryClient.invalidateQueries({ queryKey: ADMIN_USERS_QUERY_KEY });

  const createMutation = useMutation({
    mutationFn: ({
      data,
      password,
    }: {
      data: CreateAdminFormData;
      password: string;
    }) => createAdmin(data, password),
    onSuccess: () => {
      void refreshList();
      handleCloseDialog();
      setNotice('Invitation envoyée par email.');
    },
    onError: (err: unknown) =>
      setError(
        messageOf(err, "Erreur lors de la création de l'administrateur"),
      ),
  });

  const unblockMutation = useMutation({
    mutationFn: unblockUser,
    onSuccess: () => void refreshList(),
    onError: (err: unknown) =>
      setError(messageOf(err, 'Erreur lors du déblocage du compte')),
  });

  const resendMutation = useMutation({
    mutationFn: resendAdminInvitation,
    onSuccess: () => setNotice('Invitation renvoyée.'),
    onError: (err: unknown) =>
      setError(messageOf(err, "Erreur lors de l'envoi de l'invitation")),
  });

  const confirmMutation = useMutation({
    mutationFn: ({
      action,
      password,
    }: {
      action: NonNullable<PendingAction>;
      password: string;
    }) =>
      action.kind === 'revoke'
        ? revokeAdmin(action.admin.id, password)
        : resetAdminTotp(action.admin.id, password),
    onSuccess: (_data, { action }) => {
      void refreshList();
      setPendingAction(null);
      setNotice(
        action.kind === 'revoke'
          ? 'Administrateur révoqué : son compte est supprimé.'
          : "Application d'authentification réinitialisée : ses sessions sont fermées ; à sa prochaine connexion, un code par mail puis l'activation d'une nouvelle application.",
      );
    },
    // Le dialogue reste ouvert : mot de passe à corriger, ou motif du refus.
    onError: (err: unknown) =>
      setActionError(messageOf(err, 'Opération impossible')),
  });

  const clearMessages = () => {
    setError(null);
    setNotice(null);
  };

  const ask = (kind: 'reset-totp' | 'revoke', admin: Admin) => {
    clearMessages();
    setActionError(null);
    setPendingAction({ kind, admin });
  };

  const confirm = (password: string) => {
    if (!pendingAction) return;
    setActionError(null);
    confirmMutation.mutate({ action: pendingAction, password });
  };

  const handleResend = (adminId: string) => {
    clearMessages();
    resendMutation.mutate(adminId);
  };

  const handleUnblock = (adminId: string) => {
    setError(null);
    unblockMutation.mutate(adminId);
  };

  const handleOpenDialog = () => {
    setNotice(null);
    reset();
    setError(null);
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setError(null);
    setActorPassword('');
    reset();
  };

  const onSubmit = (data: CreateAdminFormData) => {
    if (!actorPassword) {
      setError('Confirmez avec votre mot de passe');
      return;
    }
    setError(null);
    createMutation.mutate({ data, password: actorPassword });
  };

  // Erreur de chargement de la liste : on l'affiche dans l'Alert (avec un fallback générique)
  const queryError =
    adminsQuery.isError && !error
      ? 'Impossible de charger la liste des administrateurs'
      : null;

  if (adminsQuery.isLoading) {
    return (
      <div className="flex justify-center items-center min-h-[400px]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  const admins = adminsQuery.data ?? [];
  const displayError = error || queryError;
  const creating = createMutation.isPending;

  const actionsFor = (admin: Admin, layout: 'card' | 'table') => (
    <AdminActions
      admin={admin}
      rights={rightsOn(admin, currentUser)}
      layout={layout}
      resendPending={resendMutation.isPending}
      onResend={() => handleResend(admin.id)}
      onUnblock={() => handleUnblock(admin.id)}
      onResetTotp={() => ask('reset-totp', admin)}
      onRevoke={() => ask('revoke', admin)}
    />
  );

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto" data-testid="admin-page">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Gestion des Administrateurs</h1>
        {isSuperAdmin && (
          <Button onClick={handleOpenDialog} data-testid="add-admin-button">
            <Plus className="mr-2 h-4 w-4" />
            Ajouter un Admin
          </Button>
        )}
      </div>

      {!isSuperAdmin && (
        <Alert className="mb-4" data-testid="admin-read-only-notice">
          <AlertDescription>
            Lecture seule : seuls les super administrateurs créent, débloquent,
            révoquent les administrateurs et réinitialisent leur application
            d&apos;authentification.
          </AlertDescription>
        </Alert>
      )}

      {displayError && (
        <Alert
          variant="destructive"
          className="mb-4"
          data-testid="admin-error-alert"
        >
          <AlertDescription className="flex items-center justify-between">
            {displayError}
            <button
              onClick={() => setError(null)}
              className="ml-2 text-sm underline bg-transparent border-none cursor-pointer"
            >
              Fermer
            </button>
          </AlertDescription>
        </Alert>
      )}

      {notice && (
        <Alert className="mb-4" data-testid="admin-notice">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      {/* Vue Mobile : Cartes */}
      <div className="block md:hidden space-y-4">
        {admins.length === 0 ? (
          <Card>
            <CardContent className="py-8">
              <p className="text-sm text-muted-foreground text-center">
                Aucun administrateur trouvé
              </p>
            </CardContent>
          </Card>
        ) : (
          admins.map((admin) => (
            <Card key={admin.id} data-testid={`admin-card-${admin.id}`}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    <span className="font-medium" data-testid="admin-name">
                      {admin.firstName} {admin.lastName}
                    </span>
                    <AdminBadges admin={admin} />
                  </div>
                  <StatusBadge admin={admin} />
                </div>
                <div className="text-sm text-muted-foreground space-y-1">
                  <p data-testid="admin-email">📧 {admin.email}</p>
                  <p data-testid="admin-role">👤 {admin.role}</p>
                </div>
                {actionsFor(admin, 'card')}
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Vue Desktop : Tableau */}
      <Card className="hidden md:block">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full" data-testid="admin-table">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-3 text-sm font-medium">
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4" />
                      Nom complet
                    </span>
                  </th>
                  <th className="text-left p-3 text-sm font-medium">Email</th>
                  <th className="text-left p-3 text-sm font-medium">Rôle</th>
                  <th className="text-left p-3 text-sm font-medium">Statut</th>
                  <th className="text-center p-3 text-sm font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {admins.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="p-6 text-center text-sm text-muted-foreground"
                    >
                      Aucun administrateur trouvé
                    </td>
                  </tr>
                ) : (
                  admins.map((admin) => (
                    <tr
                      key={admin.id}
                      className="border-b hover:bg-muted/30"
                      data-testid={`admin-row-${admin.id}`}
                    >
                      <td className="p-3">
                        <span className="flex flex-wrap items-center gap-2">
                          <span data-testid="admin-name">
                            {admin.firstName} {admin.lastName}
                          </span>
                          <AdminBadges admin={admin} />
                        </span>
                      </td>
                      <td className="p-3" data-testid="admin-email">
                        {admin.email}
                      </td>
                      <td className="p-3">
                        <span
                          className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary"
                          data-testid="admin-role"
                        >
                          {admin.role}
                        </span>
                      </td>
                      <td className="p-3">
                        <StatusBadge admin={admin} />
                      </td>
                      <td className="p-3 text-center">
                        {actionsFor(admin, 'table')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {pendingAction?.kind === 'reset-totp' && (
        <ConfirmAdminDialog
          title={`Réinitialiser le TOTP de ${pendingAction.admin.firstName} ${pendingAction.admin.lastName}`}
          description="À faire seulement si cet administrateur a perdu son téléphone, après avoir vérifié son identité par un autre moyen. Son application sera retirée : il se reconnectera par un code mail, puis devra en activer une nouvelle."
          confirmLabel="Réinitialiser"
          testId="reset-totp"
          pending={confirmMutation.isPending}
          error={actionError}
          onCancel={() => setPendingAction(null)}
          onConfirm={confirm}
        />
      )}

      {pendingAction?.kind === 'revoke' && (
        <ConfirmAdminDialog
          title={`Révoquer ${pendingAction.admin.firstName} ${pendingAction.admin.lastName}`}
          description="Son compte est supprimé, avec ses sessions et ses appareils de confiance ; le journal d'audit est conservé. Pour lui rendre un accès, il faudra l'inviter de nouveau."
          confirmLabel="Révoquer"
          testId="revoke-admin"
          pending={confirmMutation.isPending}
          error={actionError}
          onCancel={() => setPendingAction(null)}
          onConfirm={confirm}
        />
      )}

      {/* Dialog de création */}
      {dialogOpen && (
        <Dialog
          title="Créer un nouvel administrateur"
          onDismiss={handleCloseDialog}
          data-testid="create-admin-dialog"
        >
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 mt-4">
            <div className="space-y-2">
              <Label htmlFor="admin-firstname">Prénom</Label>
              <Input
                id="admin-firstname"
                {...register('firstName')}
                disabled={creating}
                className={errors.firstName ? 'border-red-500' : ''}
                data-testid="admin-firstname-input"
              />
              {errors.firstName && (
                <p className="text-sm text-red-500">
                  {errors.firstName.message}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-lastname">Nom</Label>
              <Input
                id="admin-lastname"
                {...register('lastName')}
                disabled={creating}
                className={errors.lastName ? 'border-red-500' : ''}
                data-testid="admin-lastname-input"
              />
              {errors.lastName && (
                <p className="text-sm text-red-500">
                  {errors.lastName.message}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-email">Email</Label>
              <Input
                id="admin-email"
                type="email"
                {...register('email')}
                disabled={creating}
                className={errors.email ? 'border-red-500' : ''}
                data-testid="admin-email-input"
              />
              {errors.email && (
                <p className="text-sm text-red-500">{errors.email.message}</p>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              La personne reçoit un code par email et définit elle-même son mot
              de passe.
            </p>
            <div className="space-y-2">
              <Label htmlFor="admin-actor-password">
                Votre mot de passe (confirmation)
              </Label>
              <Input
                id="admin-actor-password"
                type="password"
                autoComplete="current-password"
                value={actorPassword}
                onChange={(e) => setActorPassword(e.target.value)}
                disabled={creating}
                data-testid="admin-actor-password-input"
              />
            </div>
            <Separator />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={handleCloseDialog}
                disabled={creating}
                data-testid="cancel-admin-button"
              >
                Annuler
              </Button>
              <Button
                type="submit"
                disabled={creating}
                data-testid="submit-admin-button"
              >
                {creating ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Création...
                  </>
                ) : (
                  <>
                    <Plus className="mr-2 h-4 w-4" />
                    Créer
                  </>
                )}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
