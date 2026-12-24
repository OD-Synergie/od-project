import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  code as codeBlock,
  divider,
  note,
  paragraph,
  plainUrl,
  renderEmail,
} from '@od-project/nest-mailer';
import { OutboxHandler } from '@od-project/nest-outbox';
import { OutboxEventType, UserTwoFactorCodePayload } from '../two-factor.types';

/**
 * Handler outbox de `USER_TWO_FACTOR_CODE` : mail contenant le code du second
 * facteur. Pas de lien : le code se saisit sur l'appareil où l'utilisateur se
 * connecte. Rejoué par le worker, il renvoie le même code, toujours valable
 * tant qu'il n'est ni consommé, ni expiré, ni épuisé.
 */
@Injectable()
export class UserTwoFactorCodeHandler implements OutboxHandler<UserTwoFactorCodePayload> {
  readonly type = OutboxEventType.USER_TWO_FACTOR_CODE;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserTwoFactorCodePayload): Promise<void> {
    const forgotPasswordUrl = `${process.env.FRONT_URL}/forgot-password`;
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
        "Votre compte est protégé par la double authentification. Saisissez ce code dans l'écran de connexion pour terminer de vous connecter. Il est valide pendant 5 minutes.",
      ),
      codeBlock(otp),
      divider(),
      note(
        "Vous n'êtes pas à l'origine de cette connexion ? Quelqu'un connaît votre mot de passe : changez-le dès maintenant.",
      ),
      plainUrl(forgotPasswordUrl),
    ],
  });
}
