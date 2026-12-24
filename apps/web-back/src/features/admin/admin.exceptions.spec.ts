import { describe, it, expect } from 'vitest';
import type { BusinessException } from '@od-project/nest-common';
import {
  CannotActOnSuperAdminException,
  CannotResetOwnTotpException,
  InvitationNotPendingException,
  InvitationQuotaReachedException,
  NotAnAdminException,
  SuperAdminLimitReachedException,
  SuperAdminRequiredException,
} from './admin.exceptions';

/** Ce que le front reçoit d'une exception : statut, textes et code stable. */
function contractOf(ex: BusinessException) {
  const response = ex.getResponse() as { message: string };
  return {
    status: ex.getStatus(),
    message: response.message,
    userMessage: ex.userMessage,
    errorCode: ex.errorCode,
  };
}

describe('admin exceptions', () => {
  it.each([
    [
      new InvitationNotPendingException(),
      {
        status: 409,
        message: 'No pending invitation for this account',
        userMessage: "Ce compte n'a pas d'invitation en attente",
        errorCode: 'INVITATION_NOT_PENDING',
      },
    ],
    [
      new CannotResetOwnTotpException(),
      {
        status: 403,
        message: 'An administrator cannot reset their own authenticator app',
        userMessage:
          "Vous ne pouvez pas réinitialiser votre propre application d'authentification depuis le panel. Pour changer de téléphone, utilisez « Remplacer l'application » dans « Mes infos ».",
        errorCode: 'CANNOT_RESET_OWN_TOTP',
      },
    ],
    [
      new InvitationQuotaReachedException(),
      {
        status: 429,
        message: 'Daily invitation code quota reached',
        userMessage:
          "Trop d'invitations envoyées à ce compte aujourd'hui. Réessayez demain.",
        errorCode: 'INVITATION_QUOTA_REACHED',
      },
    ],
    [
      new SuperAdminRequiredException(),
      {
        status: 403,
        message: 'This action is reserved to super administrators',
        userMessage: 'Cette action est réservée aux super administrateurs.',
        errorCode: 'SUPER_ADMIN_REQUIRED',
      },
    ],
    [
      new CannotActOnSuperAdminException(),
      {
        status: 403,
        message: 'A super administrator cannot be managed from the panel',
        userMessage:
          'Un super administrateur ne peut pas être modifié depuis le panel.',
        errorCode: 'CANNOT_ACT_ON_SUPER_ADMIN',
      },
    ],
    [
      new NotAnAdminException(),
      {
        status: 409,
        message: 'Target account is not an administrator',
        userMessage: "Ce compte n'est pas un administrateur.",
        errorCode: 'NOT_AN_ADMIN',
      },
    ],
    [
      new SuperAdminLimitReachedException(2),
      {
        status: 409,
        message: 'There are already 2 super administrators',
        userMessage: 'Il y a déjà 2 super administrateurs.',
        errorCode: 'SUPER_ADMIN_LIMIT_REACHED',
      },
    ],
  ])('%s keeps its contract', (ex, expected) => {
    expect(contractOf(ex)).toEqual(expected);
  });
});
