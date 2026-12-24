import { HttpStatus } from '@nestjs/common';
import { BusinessException } from '@od-project/nest-common';

export class InvitationNotPendingException extends BusinessException {
  constructor() {
    super(
      'No pending invitation for this account',
      "Ce compte n'a pas d'invitation en attente",
      HttpStatus.CONFLICT,
      'INVITATION_NOT_PENDING',
    );
  }
}

/**
 * Un administrateur ne réinitialise pas sa propre application
 * d'authentification depuis le panel : ce serait un contournement du TOTP par
 * une session volée. Pour lui-même, il remplace son application (mot de
 * passe et code de l'application actuelle) depuis « Mes infos ».
 */
export class CannotResetOwnTotpException extends BusinessException {
  constructor() {
    super(
      'An administrator cannot reset their own authenticator app',
      "Vous ne pouvez pas réinitialiser votre propre application d'authentification depuis le panel. Pour changer de téléphone, utilisez « Remplacer l'application » dans « Mes infos ».",
      HttpStatus.FORBIDDEN,
      'CANNOT_RESET_OWN_TOTP',
    );
  }
}

export class InvitationQuotaReachedException extends BusinessException {
  constructor() {
    super(
      'Daily invitation code quota reached',
      "Trop d'invitations envoyées à ce compte aujourd'hui. Réessayez demain.",
      HttpStatus.TOO_MANY_REQUESTS,
      'INVITATION_QUOTA_REACHED',
    );
  }
}

/** Action réservée à un super administrateur. */
export class SuperAdminRequiredException extends BusinessException {
  constructor() {
    super(
      'This action is reserved to super administrators',
      'Cette action est réservée aux super administrateurs.',
      HttpStatus.FORBIDDEN,
      'SUPER_ADMIN_REQUIRED',
    );
  }
}

/**
 * Aucun administrateur, super administrateur compris, n'agit sur un super
 * administrateur depuis le panel : son statut et ses accès se gèrent sur le
 * serveur.
 */
export class CannotActOnSuperAdminException extends BusinessException {
  constructor() {
    super(
      'A super administrator cannot be managed from the panel',
      'Un super administrateur ne peut pas être modifié depuis le panel.',
      HttpStatus.FORBIDDEN,
      'CANNOT_ACT_ON_SUPER_ADMIN',
    );
  }
}

/** L'action vise un administrateur, et ce compte n'en est pas un. */
export class NotAnAdminException extends BusinessException {
  constructor() {
    super(
      'Target account is not an administrator',
      "Ce compte n'est pas un administrateur.",
      HttpStatus.CONFLICT,
      'NOT_AN_ADMIN',
    );
  }
}

/** Plafond de super administrateurs atteint (commande serveur). */
export class SuperAdminLimitReachedException extends BusinessException {
  constructor(max: number) {
    super(
      `There are already ${max} super administrators`,
      `Il y a déjà ${max} super administrateurs.`,
      HttpStatus.CONFLICT,
      'SUPER_ADMIN_LIMIT_REACHED',
    );
  }
}
