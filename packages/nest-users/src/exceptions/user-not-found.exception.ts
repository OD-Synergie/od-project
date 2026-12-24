import { HttpException, HttpStatus } from '@nestjs/common';

export class UserNotFoundException extends HttpException {
  public readonly userMessage = 'Utilisateur introuvable';

  constructor(userId: string) {
    super(
      {
        message: `User with id ${userId} not found`,
        userMessage: 'Utilisateur introuvable',
        statusCode: HttpStatus.NOT_FOUND,
      },
      HttpStatus.NOT_FOUND,
    );
  }
}
