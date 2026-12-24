import { HttpException, HttpStatus } from '@nestjs/common';

export class LastAdminException extends HttpException {
  public readonly userMessage =
    'Impossible de supprimer le dernier administrateur';
  public readonly errorCode = 'LAST_ADMIN';

  constructor() {
    super(
      {
        message: 'Cannot delete the last remaining admin',
        userMessage: 'Impossible de supprimer le dernier administrateur',
        errorCode: 'LAST_ADMIN',
        statusCode: HttpStatus.CONFLICT,
      },
      HttpStatus.CONFLICT,
    );
  }
}
