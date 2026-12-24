import { HttpException, HttpStatus } from '@nestjs/common';

const USER_MESSAGE =
  "Compte temporairement bloqué suite à plusieurs échecs de connexion. Un code vous a été envoyé par email pour vous reconnecter (ou, si trop de codes ont été demandés aujourd'hui, un lien pour choisir un nouveau mot de passe, qui débloque aussi le compte).";
const ERROR_CODE = 'LOGIN_RECOVERY_REQUIRED';

/**
 * Levée par `AuthService.login` quand le compte est `isBlocked` (seuil
 * `LOGIN_RECOVERY_THRESHOLD` atteint, ou déjà bloqué d'une tentative
 * précédente). Le mot de passe n'est alors plus du tout vérifié — seule la
 * saisie du code reçu par mail (`POST /auth/login-with-code`) peut débloquer
 * le compte.
 *
 * `errorCode` permet au front de distinguer ce cas d'un simple échec
 * d'identifiants sans dépendre du texte de `userMessage` (cf. règle projet :
 * jamais de discrimination sur un message destiné à l'affichage).
 */
export class LoginRecoveryRequiredException extends HttpException {
  public readonly userMessage = USER_MESSAGE;
  public readonly errorCode = ERROR_CODE;

  /**
   * @param blockedUserId compte que cette requête vient de bloquer (absent
   * s'il l'était déjà) : sert au contrôleur à journaliser `ACCOUNT_BLOCKED`,
   * avec l'IP qu'il est seul à connaître. Jamais renvoyé au client.
   */
  constructor(public readonly blockedUserId?: string) {
    super(
      {
        message: 'Account blocked pending login recovery code',
        userMessage: USER_MESSAGE,
        errorCode: ERROR_CODE,
        statusCode: HttpStatus.FORBIDDEN,
      },
      HttpStatus.FORBIDDEN,
    );
  }
}
