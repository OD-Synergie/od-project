import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Email déjà pris. Aucune valeur liée à l'email dans le message technique (ni
 * l'adresse ni son blind index) : il finit dans les journaux.
 */
export class DuplicateEmailException extends HttpException {
  public readonly userMessage = 'Cet email est déjà utilisé';

  constructor() {
    super(
      {
        message: 'Email already exists',
        userMessage: 'Cet email est déjà utilisé',
        statusCode: HttpStatus.CONFLICT,
      },
      HttpStatus.CONFLICT,
    );
  }
}
