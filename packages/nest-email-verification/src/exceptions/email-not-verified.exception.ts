import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  "Votre email n'est pas encore vérifié. Cliquez sur le lien reçu par mail ou demandez un nouveau lien.";
const ERROR_CODE = 'EMAIL_NOT_VERIFIED';

/**
 * `errorCode` permet au front de distinguer ce cas d'un simple échec
 * d'identifiants sans dépendre du texte de `userMessage` (cf. règle projet :
 * jamais de discrimination sur un message destiné à l'affichage).
 */
export class EmailNotVerifiedException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  constructor() {
    super(
      {
        message: 'Email not verified',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.FORBIDDEN,
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
