import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  code as codeBlock,
  divider,
  footnote,
  note,
  paragraph,
  renderEmail,
} from '@od-project/nest-mailer';
import { OutboxHandler } from '@od-project/nest-outbox';
import {
  OutboxEventType,
  UserEmailVerificationCodePayload,
} from '../email-verification.types';
import { CODE_TTL_MS } from '@od-project/nest-common';

/**
 * Handler outbox pour `USER_EMAIL_VERIFICATION_CODE` : mail contenant un code à
 * 6 chiffres à saisir DANS L'APPLICATION (pas de lien : le client n'a pas de site
 * web public). Rejouer l'event renvoie le même code : sans conséquence (il reste
 * valide tant qu'il n'est ni consommé, ni expiré, ni épuisé).
 */
@Injectable()
export class UserEmailVerificationCodeHandler implements OutboxHandler<UserEmailVerificationCodePayload> {
  readonly type = OutboxEventType.USER_EMAIL_VERIFICATION_CODE;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserEmailVerificationCodePayload): Promise<void> {
    const minutes = CODE_TTL_MS / 60000;
    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: 'Votre code de vérification',
      html: buildHtml(payload.firstName, payload.code, minutes),
    });
  }
}

function buildHtml(firstName: string, code: string, minutes: number): string {
  return renderEmail({
    title: 'Votre code de vérification',
    heading: `Bienvenue ${firstName}`,
    blocks: [
      paragraph(
        `Saisissez ce code dans l'application pour activer votre compte. Il est valide pendant ${minutes} minutes.`,
      ),
      codeBlock(code),
      note(
        "Le code a expiré ? Dans l'application, demandez-en un nouveau depuis l'écran de vérification.",
      ),
      divider(),
      footnote(
        "Vous n'avez pas créé de compte ? Ignorez ce mail, aucune action ne sera réalisée.",
      ),
    ],
  });
}
