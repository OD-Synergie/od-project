import { Inject, Injectable } from '@nestjs/common';
import {
  MAILER_PORT,
  MailerPort,
  button,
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
  UserPasswordResetPayload,
} from '../password-reset.types';

/**
 * Handler outbox pour `USER_PASSWORD_RESET`.
 *
 * Construit l'URL `${FRONT_URL}/reset-password#token=...` et envoie un mail
 * HTML inline minimaliste via le `MailerPort` (impl Brevo en prod, InMemory
 * en test). Le jeton est placé dans le fragment (`#`) : le navigateur ne
 * l'envoie jamais au serveur, il n'apparaît donc dans aucun journal d'accès.
 *
 * Idempotence : si le worker rejoue cet event (crash entre envoi et marquage
 * DONE), le user reçoit un 2ᵉ mail identique. Le token reste valide tant que
 * non consommé/expiré — pas de risque de double reset (un seul des deux
 * clics gagnera, le second tombera sur `usedAt` déjà posé).
 */
@Injectable()
export class UserPasswordResetHandler implements OutboxHandler<UserPasswordResetPayload> {
  readonly type = OutboxEventType.USER_PASSWORD_RESET;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserPasswordResetPayload): Promise<void> {
    const frontUrl = process.env.FRONT_URL;
    const resetUrl = `${frontUrl}/reset-password#token=${encodeURIComponent(payload.token)}`;

    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: 'Réinitialisez votre mot de passe',
      html: buildHtml(payload.firstName, resetUrl, payload.reason),
    });
  }
}

/** Texte d'introduction : demande du titulaire, ou lien à la place d'un code. */
const INTRO = {
  request:
    'Vous avez demandé la réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour en choisir un nouveau. Ce lien est valide pendant 1 heure.',
  'code-quota':
    "Trop de codes ont été demandés aujourd'hui pour votre compte : nous vous envoyons ce lien à la place. Choisissez un nouveau mot de passe avec le bouton ci-dessous ; cela débloque aussi votre compte. Ce lien est valide pendant 1 heure.",
} as const;

function buildHtml(
  firstName: string,
  resetUrl: string,
  reason?: 'code-quota',
): string {
  return renderEmail({
    title: 'Réinitialisez votre mot de passe',
    heading: `Bonjour ${firstName}`,
    blocks: [
      paragraph(INTRO[reason ?? 'request']),
      button('Réinitialiser mon mot de passe', resetUrl),
      note(
        'Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :',
      ),
      plainUrl(resetUrl),
      divider(),
      footnote(
        "Vous n'avez pas demandé cette réinitialisation ? Ignorez ce mail, votre mot de passe ne sera pas modifié.",
      ),
    ],
  });
}
