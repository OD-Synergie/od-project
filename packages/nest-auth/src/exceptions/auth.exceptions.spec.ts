import { describe, expect, it } from 'vitest';
import {
  AdminAccountProtectedException,
  CannotDeleteOtherAccountException,
  InvalidCredentialsException,
  InvalidCurrentPasswordException,
} from './auth.exceptions';

describe('auth exceptions', () => {
  it.each([
    [
      new InvalidCredentialsException(),
      401,
      undefined,
      'Identifiants invalides',
    ],
    [
      new InvalidCurrentPasswordException(),
      400,
      'INVALID_PASSWORD',
      'Mot de passe incorrect',
    ],
    [
      new CannotDeleteOtherAccountException(),
      403,
      'CANNOT_DELETE_OTHER_ACCOUNT',
      'Vous ne pouvez supprimer que votre propre compte',
    ],
    [
      new AdminAccountProtectedException(),
      403,
      'ADMIN_ACCOUNT_PROTECTED',
      "Le compte d'un administrateur ne peut être révoqué que par un super administrateur, depuis l'administration.",
    ],
  ])('%s -> %i %s', (error, status, errorCode, userMessage) => {
    expect(error.getStatus()).toBe(status);
    expect(error.errorCode).toBe(errorCode);
    expect(error.userMessage).toBe(userMessage);
    expect(error.message).not.toBe('');
  });
});
