import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  'Ce lien est invalide ou expiré. Demandez un nouveau lien de réinitialisation.';

export class InvalidPasswordResetTokenException extends HttpException {
  public readonly userMessage = USER_MESSAGE;

  constructor() {
    super(
      {
        message: 'Invalid or expired password reset token',
        userMessage: USER_MESSAGE,
        statusCode: HttpStatus.BAD_REQUEST,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}
