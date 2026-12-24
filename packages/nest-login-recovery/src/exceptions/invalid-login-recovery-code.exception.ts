import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  'Ce code est invalide ou expiré. Demandez un nouveau code.';
const ERROR_CODE = 'INVALID_LOGIN_RECOVERY_CODE';

export class InvalidLoginRecoveryCodeException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  constructor() {
    super(
      {
        message: 'Invalid, expired or exhausted login recovery code',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.BAD_REQUEST,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}
