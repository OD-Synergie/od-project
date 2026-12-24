import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  code as codeBlock,
  divider,
  footnote,
  paragraph,
  renderEmail,
} from '@od-project/nest-mailer';
import { OutboxHandler } from '@od-project/nest-outbox';
import {
  OutboxEventType,
  UserPasswordResetCodePayload,
} from '../password-reset.types';
import { CODE_TTL_MS } from '@od-project/nest-common';

/**
 * Handler outbox pour `USER_PASSWORD_RESET_CODE` : mail contenant un code à 6
 * chiffres à saisir DANS L'APPLICATION (pas de lien). Rejouer l'event renvoie le
 * même code, sans conséquence.
 */
@Injectable()
export class UserPasswordResetCodeHandler implements OutboxHandler<UserPasswordResetCodePayload> {
  readonly type = OutboxEventType.USER_PASSWORD_RESET_CODE;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserPasswordResetCodePayload): Promise<void> {
    const minutes = CODE_TTL_MS / 60000;
    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: 'Votre code de réinitialisation',
      html: buildHtml(payload.firstName, payload.code, minutes),
    });
  }
}

function buildHtml(firstName: string, code: string, minutes: number): string {
  return renderEmail({
    title: 'Votre code de réinitialisation',
    heading: `Bonjour ${firstName}`,
    blocks: [
      paragraph(
        `Saisissez ce code dans l'application pour choisir un nouveau mot de passe. Il est valide pendant ${minutes} minutes.`,
      ),
      codeBlock(code),
      divider(),
      footnote(
        "Vous n'avez pas demandé cette réinitialisation ? Ignorez ce mail, votre mot de passe ne sera pas modifié.",
      ),
    ],
  });
}
