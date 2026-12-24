import { HttpException, HttpStatus } from '@nestjs/common';

/** Sans super administrateur, plus personne ne crée ni ne gère les admins. */
export class LastSuperAdminException extends HttpException {
  public readonly userMessage =
    'Impossible de retirer le dernier super administrateur.';
  public readonly errorCode = 'LAST_SUPER_ADMIN';

  constructor() {
    super(
      {
        message: 'Cannot remove the last super administrator',
        userMessage: 'Impossible de retirer le dernier super administrateur.',
        errorCode: 'LAST_SUPER_ADMIN',
        statusCode: HttpStatus.CONFLICT,
      },
      HttpStatus.CONFLICT,
    );
  }
}
