import { Injectable } from '@nestjs/common';
import {
  AuthCoreService,
  type MailRecipient,
  type PasswordResetResult,
} from '@od-project/nest-auth';
import { InvalidPasswordResetCodeException } from '@od-project/nest-password-reset';
import { TotpEnrollmentRequiredException } from '@od-project/nest-two-factor';
import type { User } from '@od-project/nest-users';

/**
 * Authentification du mobile : parcours communs (`AuthCoreService`), et mot de
 * passe oublié par code à 6 chiffres saisi dans l'app.
 */
@Injectable()
export class AuthService extends AuthCoreService {
  protected async sendPasswordReset(recipient: MailRecipient): Promise<void> {
    await this.passwordReset.requestCode(recipient);
  }

  /** L'application d'authentification d'un administrateur s'active sur le web. */
  protected assertMayOpenSession(user: User): void {
    if (this.twoFactor.requiresTotpEnrollment(user)) {
      throw new TotpEnrollmentRequiredException();
    }
  }

  /**
   * Consomme le code et applique le nouveau mot de passe. Le hash est calculé
   * avant la recherche du compte : un email inconnu ne se distingue ni par la
   * réponse (même erreur qu'un code faux) ni par sa durée.
   */
  async resetPassword(
    email: string,
    code: string,
    newPassword: string,
  ): Promise<PasswordResetResult> {
    const newPasswordHash = await this.passwordService.hash(newPassword);
    const user = await this.usersService.findUserByEmail(email);
    if (!user) throw new InvalidPasswordResetCodeException();
    return this.afterPasswordReset(
      await this.passwordReset.resetPasswordWithCode({
        userId: user.id,
        code,
        newPasswordHash,
      }),
    );
  }
}
