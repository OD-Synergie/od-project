import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  code as codeBlock,
  divider,
  footnote,
  note,
  paragraph,
  plainUrl,
  renderEmail,
} from '@od-project/nest-mailer';
import { OutboxHandler } from '@od-project/nest-outbox';
import {
  OutboxEventType,
  UserLoginRecoveryCodePayload,
} from '../login-recovery.types';

/**
 * Handler outbox pour `USER_LOGIN_RECOVERY_CODE`.
 *
 * Contrairement à verify-email/reset-password, pas de lien cliquable : le
 * code doit être saisi dans l'app/le formulaire où l'utilisateur est en train
 * de se connecter, sur ce même appareil. Le mail rappelle aussi la
 * possibilité de réinitialiser le mot de passe (`${FRONT_URL}/forgot-password`)
 * si l'utilisateur préfère cette voie.
 *
 * Idempotence : si le worker rejoue cet event, le user reçoit un 2ᵉ mail avec
 * le même code — sans conséquence, le code reste valide tant que non
 * consommé/expiré/épuisé.
 */
@Injectable()
export class UserLoginRecoveryCodeHandler implements OutboxHandler<UserLoginRecoveryCodePayload> {
  readonly type = OutboxEventType.USER_LOGIN_RECOVERY_CODE;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserLoginRecoveryCodePayload): Promise<void> {
    const frontUrl = process.env.FRONT_URL;
    const forgotPasswordUrl = `${frontUrl}/forgot-password`;

    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: 'Votre code de connexion',
      html: buildHtml(payload.firstName, payload.otp, forgotPasswordUrl),
    });
  }
}

function buildHtml(
  firstName: string,
  otp: string,
  forgotPasswordUrl: string,
): string {
  return renderEmail({
    title: 'Votre code de connexion',
    heading: `Bonjour ${firstName}`,
    blocks: [
      paragraph(
        "Suite à plusieurs échecs de connexion, votre compte est temporairement bloqué. Saisissez ce code dans l'écran de connexion pour vous reconnecter. Il est valide pendant 5 minutes.",
      ),
      codeBlock(otp),
      divider(),
      note('Vous pouvez aussi choisir de réinitialiser votre mot de passe :'),
      plainUrl(forgotPasswordUrl),
      divider(),
      footnote(
        "Vous n'êtes pas à l'origine de ces tentatives de connexion ? Vous pouvez ignorer ce mail, ou réinitialiser votre mot de passe par précaution via le lien ci-dessus.",
      ),
    ],
  });
}
