import { Injectable } from '@nestjs/common';
import {
  AuthCoreService,
  type MailRecipient,
  type PasswordResetResult,
} from '@od-project/nest-auth';

/**
 * Authentification du web : parcours communs (`AuthCoreService`), et mot de
 * passe oublié par lien envoyé par mail.
 */
@Injectable()
export class AuthService extends AuthCoreService {
  /**
   * Un lien encore valide n'est ni annulé ni remplacé : qui redemanderait sans
   * cesse annulerait sinon celui du titulaire.
   */
  protected async sendPasswordReset(recipient: MailRecipient): Promise<void> {
    await this.passwordReset.requestReset(recipient);
  }

  /** Consomme le jeton du lien et applique le nouveau mot de passe. */
  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<PasswordResetResult> {
    const newPasswordHash = await this.passwordService.hash(newPassword);
    return this.afterPasswordReset(
      await this.passwordReset.resetPassword({ token, newPasswordHash }),
    );
  }
}
