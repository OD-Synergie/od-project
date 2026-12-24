import { HttpStatus } from '@nestjs/common';
import { BusinessException } from '@od-project/nest-common';

/** Email inconnu ou mot de passe faux : même réponse (anti-énumération). */
export class InvalidCredentialsException extends BusinessException {
  constructor() {
    super(
      'Invalid email or password',
      'Identifiants invalides',
      HttpStatus.UNAUTHORIZED,
    );
  }
}

/**
 * Confirmation par mot de passe refusée à un utilisateur connecté. 400 et non
 * 401 : le front ne doit pas y voir une session expirée.
 */
export class InvalidCurrentPasswordException extends BusinessException {
  constructor() {
    super(
      'Current password confirmation failed',
      'Mot de passe incorrect',
      HttpStatus.BAD_REQUEST,
      'INVALID_PASSWORD',
    );
  }
}

/** Suppression du compte d'un autre sans être administrateur. */
export class CannotDeleteOtherAccountException extends BusinessException {
  constructor() {
    super(
      'Only an administrator can delete the account of another user',
      'Vous ne pouvez supprimer que votre propre compte',
      HttpStatus.FORBIDDEN,
      'CANNOT_DELETE_OTHER_ACCOUNT',
    );
  }
}

/**
 * Le compte d'un autre administrateur ne se supprime pas ici : il se révoque
 * depuis l'administration, par un super administrateur.
 */
export class AdminAccountProtectedException extends BusinessException {
  constructor() {
    super(
      'An administrator account can only be revoked from the admin panel',
      "Le compte d'un administrateur ne peut être révoqué que par un super administrateur, depuis l'administration.",
      HttpStatus.FORBIDDEN,
      'ADMIN_ACCOUNT_PROTECTED',
    );
  }
}
