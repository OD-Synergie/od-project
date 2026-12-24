import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  'La double authentification est obligatoire pour les administrateurs.';
const ERROR_CODE = 'TWO_FACTOR_MANDATORY';

/** Un administrateur tente de désactiver son second facteur. */
export class TwoFactorMandatoryException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  constructor() {
    super(
      {
        message: 'Two-factor authentication is mandatory for this account',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.FORBIDDEN,
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
