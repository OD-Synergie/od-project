import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  'Ce code est invalide ou expiré. Demandez un nouveau code de vérification.';
const ERROR_CODE = 'INVALID_VERIFICATION_CODE';

/**
 * Code de vérification d'email inconnu, faux, expiré ou épuisé. Même exception
 * (et même message) pour un email inconnu : pas d'énumération de comptes.
 */
export class InvalidVerificationCodeException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  constructor() {
    super(
      {
        message: 'Invalid, expired or exhausted email verification code',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.BAD_REQUEST,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}
