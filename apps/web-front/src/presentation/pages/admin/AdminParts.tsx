'use client';

import type { Admin } from '@api/admin.api';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog } from '@/components/ui/dialog';
import {
  Crown,
  Loader2,
  LockOpen,
  RotateCcw,
  Smartphone,
  UserX,
} from 'lucide-react';

/** Ce que l'administrateur connecté peut faire sur la ligne d'un autre admin. */
export interface AdminRights {
  resend: boolean;
  unblock: boolean;
  resetTotp: boolean;
  revoke: boolean;
}

/**
 * Seul un super admin gère les admins, jamais un super admin ni lui-même ;
 * un admin simple voit le panel en lecture seule.
 */
export function rightsOn(
  admin: Admin,
  currentUser: { id: string; isSuperAdmin?: boolean } | null,
): AdminRights {
  const manage =
    currentUser?.isSuperAdmin === true &&
    !admin.isSuperAdmin &&
    admin.id !== currentUser.id;
  return {
    resend: manage && admin.invitationPending === true,
    unblock: manage && admin.isBlocked,
    resetTotp: manage && admin.twoFactorMethod === 'TOTP',
    revoke: manage,
  };
}

const BADGE = 'inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full';

/** Badges « Super admin » et état de l'application d'authentification. */
export function AdminBadges({ admin }: { admin: Admin }) {
  const totpActive = admin.twoFactorMethod === 'TOTP';
  return (
    <>
      {admin.isSuperAdmin && (
        <span
          className={`${BADGE} bg-violet-100 text-violet-800`}
          data-testid="admin-super-badge"
        >
          <Crown className="h-3 w-3" />
          Super admin
        </span>
      )}
      <span
        className={
          totpActive
            ? `${BADGE} bg-primary/10 text-primary`
            : `${BADGE} bg-amber-100 text-amber-800`
        }
        title="Application d'authentification"
        data-testid="admin-totp-status"
        data-active={totpActive}
      >
        <Smartphone className="h-3 w-3" />
        {totpActive ? 'TOTP activé' : 'TOTP à activer'}
      </span>
    </>
  );
}

interface AdminActionsProps {
  admin: Admin;
  rights: AdminRights;
  layout: 'card' | 'table';
  resendPending: boolean;
  onResend: () => void;
  onUnblock: () => void;
  onResetTotp: () => void;
  onRevoke: () => void;
}

/** Boutons d'action d'une ligne (carte sur mobile, icônes dans le tableau). */
export function AdminActions({
  admin,
  rights,
  layout,
  resendPending,
  onResend,
  onUnblock,
  onResetTotp,
  onRevoke,
}: AdminActionsProps) {
  const card = layout === 'card';
  const iconButton =
    'p-1.5 rounded-md hover:bg-accent text-primary bg-transparent border-none cursor-pointer';
  return (
    <>
      {rights.resend && (
        <Button
          size="sm"
          variant="outline"
          className={card ? 'w-full mt-3' : undefined}
          disabled={resendPending}
          onClick={onResend}
          data-testid={`resend-invitation-${admin.id}`}
        >
          Renvoyer l&apos;invitation
        </Button>
      )}
      {rights.unblock &&
        (card ? (
          <Button
            size="sm"
            className="w-full mt-3"
            onClick={onUnblock}
            data-testid={`unblock-admin-${admin.id}`}
          >
            <LockOpen className="mr-2 h-4 w-4" />
            Débloquer le compte
          </Button>
        ) : (
          <button
            title="Débloquer le compte"
            onClick={onUnblock}
            className={iconButton}
            data-testid={`unblock-admin-${admin.id}`}
          >
            <LockOpen className="h-4 w-4" />
          </button>
        ))}
      {rights.resetTotp &&
        (card ? (
          <Button
            size="sm"
            variant="outline"
            className="w-full mt-3"
            onClick={onResetTotp}
            data-testid={`reset-totp-${admin.id}`}
          >
            <RotateCcw className="mr-2 h-4 w-4" />
            Réinitialiser le TOTP
          </Button>
        ) : (
          <button
            title="Réinitialiser le TOTP"
            onClick={onResetTotp}
            className={iconButton}
            data-testid={`reset-totp-${admin.id}`}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        ))}
      {rights.revoke &&
        (card ? (
          <Button
            size="sm"
            variant="outline"
            className="w-full mt-3 text-destructive"
            onClick={onRevoke}
            data-testid={`revoke-admin-${admin.id}`}
          >
            <UserX className="mr-2 h-4 w-4" />
            Révoquer
          </Button>
        ) : (
          <button
            title="Révoquer"
            onClick={onRevoke}
            className={`${iconButton} text-destructive`}
            data-testid={`revoke-admin-${admin.id}`}
          >
            <UserX className="h-4 w-4" />
          </button>
        ))}
    </>
  );
}

interface ConfirmAdminDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  testId: string;
  pending: boolean;
  /** Refus du serveur (`INVALID_PASSWORD`…) : le dialogue reste ouvert. */
  error: string | null;
  onCancel: () => void;
  /** Confirmé avec le mot de passe de l'administrateur qui agit. */
  onConfirm: (password: string) => void;
}

/**
 * Confirmation d'une action irréversible sur un administrateur, par le mot de
 * passe de celui qui agit (une session volée ne suffit pas).
 */
export function ConfirmAdminDialog({
  title,
  description,
  confirmLabel,
  testId,
  pending,
  error,
  onCancel,
  onConfirm,
}: ConfirmAdminDialogProps) {
  const [password, setPassword] = useState('');
  return (
    <Dialog title={title} onDismiss={onCancel} data-testid={`${testId}-dialog`}>
      <p className="text-sm text-muted-foreground mb-4">{description}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (password) onConfirm(password);
        }}
        className="space-y-4"
      >
        <div className="space-y-2">
          <Label htmlFor={`${testId}-password`}>Votre mot de passe</Label>
          <Input
            id={`${testId}-password`}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={pending}
            data-testid={`${testId}-password-input`}
          />
        </div>
        {error && (
          <p
            className="text-sm text-destructive"
            role="alert"
            data-testid={`${testId}-error`}
          >
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={pending}
            data-testid={`${testId}-cancel-button`}
          >
            Annuler
          </Button>
          <Button
            type="submit"
            variant="destructive"
            disabled={pending || !password}
            data-testid={`${testId}-confirm-button`}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
