import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  button,
  code as codeBlock,
  divider,
  footnote,
  paragraph,
  renderEmail,
} from '@od-project/nest-mailer';
import { OutboxHandler } from '@od-project/nest-outbox';
import {
  OutboxEventType,
  UserAdminInvitationPayload,
} from '../password-reset.types';
import { CODE_TTL_MS } from '@od-project/nest-common';

/**
 * Handler outbox pour `USER_ADMIN_INVITATION` : code à 6 chiffres et lien vers
 * la page d'activation (`/admin-invitation`). Le lien ne porte aucun secret ;
 * l'adresse est placée dans le fragment (`#email=`) pour ne pas finir dans les
 * journaux d'accès du serveur.
 */
@Injectable()
export class UserAdminInvitationHandler implements OutboxHandler<UserAdminInvitationPayload> {
  readonly type = OutboxEventType.USER_ADMIN_INVITATION;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserAdminInvitationPayload): Promise<void> {
    const minutes = CODE_TTL_MS / 60000;
    const activationUrl = `${process.env.FRONT_URL}/admin-invitation#email=${encodeURIComponent(payload.email)}`;
    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: 'Activez votre compte administrateur',
      html: buildHtml(payload.firstName, payload.code, minutes, activationUrl),
    });
  }
}

function buildHtml(
  firstName: string,
  code: string,
  minutes: number,
  activationUrl: string,
): string {
  return renderEmail({
    title: 'Activez votre compte administrateur',
    heading: `Bonjour ${firstName}`,
    blocks: [
      paragraph(
        `Un compte administrateur a été créé pour vous. Ouvrez la page d'activation, saisissez ce code puis choisissez votre mot de passe. Le code est valide pendant ${minutes} minutes ; la page permet d'en demander un nouveau.`,
      ),
      codeBlock(code),
      button('Activer mon compte', activationUrl),
      divider(),
      footnote("Vous n'attendiez pas cette invitation ? Ignorez ce mail."),
    ],
  });
}
