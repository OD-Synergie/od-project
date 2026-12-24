import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  details,
  formatMailDate,
  paragraph,
  plainUrl,
  renderEmail,
} from '@od-project/nest-mailer';
import { OutboxHandler } from '@od-project/nest-outbox';
import {
  OutboxEventType,
  type UserNewDeviceLoginPayload,
} from '../audit.types';

const SOURCE_LABEL = {
  web: 'le site web',
  mobile: "l'application mobile",
} as const;

/**
 * Handler outbox pour `USER_NEW_DEVICE_LOGIN` : mail \"nouvelle connexion\".
 *
 * Le mail invite à réinitialiser le mot de passe (`${FRONT_URL}/forgot-password`)
 * si la connexion n'est pas celle de l'utilisateur. Rejouer l'event renvoie le
 * même mail : sans conséquence.
 */
@Injectable()
export class UserNewDeviceHandler implements OutboxHandler<UserNewDeviceLoginPayload> {
  readonly type = OutboxEventType.USER_NEW_DEVICE_LOGIN;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserNewDeviceLoginPayload): Promise<void> {
    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: 'Nouvelle connexion à votre compte',
      html: buildHtml(payload, `${process.env.FRONT_URL}/forgot-password`),
    });
  }
}

function buildHtml(
  payload: UserNewDeviceLoginPayload,
  resetUrl: string,
): string {
  return renderEmail({
    title: 'Nouvelle connexion à votre compte',
    heading: `Bonjour ${payload.firstName}`,
    blocks: [
      paragraph(
        'Une connexion à votre compte a eu lieu depuis un appareil ou un lieu que nous ne connaissions pas.',
      ),
      details([
        ['Date', formatMailDate(payload.occurredAt)],
        ['Adresse IP', payload.ip ?? 'inconnue'],
        ['Depuis', SOURCE_LABEL[payload.source]],
      ]),
      paragraph(
        "Si c'est bien vous, vous n'avez rien à faire. Sinon, changez votre mot de passe sans attendre :",
      ),
      plainUrl(resetUrl),
    ],
  });
}
