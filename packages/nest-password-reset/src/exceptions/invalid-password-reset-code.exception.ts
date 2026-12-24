import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  'Ce code est invalide ou expiré. Demandez un nouveau code de réinitialisation.';
const ERROR_CODE = 'INVALID_PASSWORD_RESET_CODE';

/**
 * Code de reset inconnu, faux, expiré ou épuisé. Même exception pour un email
 * inconnu : pas d'énumération de comptes.
 */
export class InvalidPasswordResetCodeException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  constructor() {
    super(
      {
        message: 'Invalid, expired or exhausted password reset code',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.BAD_REQUEST,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}
