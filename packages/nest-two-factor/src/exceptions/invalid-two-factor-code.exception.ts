import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  'Ce code est invalide ou expiré. Demandez un nouveau code, ou reconnectez-vous.';
const ERROR_CODE = 'INVALID_TWO_FACTOR_CODE';

/**
 * Code du second facteur refusé : aucun code actif, expiré, épuisé (3 essais),
 * incorrect, ou jeton de défi invalide ou expiré. Une seule réponse pour tous
 * ces cas.
 */
export class InvalidTwoFactorCodeException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  constructor() {
    super(
      {
        message: 'Invalid, expired or exhausted two-factor code',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.BAD_REQUEST,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}
