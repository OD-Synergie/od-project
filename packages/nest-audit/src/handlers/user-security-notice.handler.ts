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
  type SecurityNoticeKindType,
  type UserSecurityNoticePayload,
} from '../audit.types';

interface NoticeText {
  subject: string;
  /** Ce qui s'est passé. */
  what: string;
  /** Que faire si le titulaire n'en est pas l'auteur (ou ne l'attendait pas). */
  ifNotYou: string;
}

const CHANGE_PASSWORD =
  'Si ce n’est pas vous, changez votre mot de passe sans attendre';
const CONTACT_SUPER_ADMIN =
  'Si vous ne l’avez pas demandé, prévenez sans attendre un super administrateur';

const TEXTS: Record<SecurityNoticeKindType, NoticeText> = {
  TOTP_ENABLED: {
    subject: "Application d'authentification activée",
    what: "Une application d'authentification vient d'être activée sur votre compte : elle sera demandée à chaque connexion.",
    ifNotYou: `${CHANGE_PASSWORD}, puis prévenez un super administrateur :`,
  },
  TOTP_REPLACED: {
    subject: "Application d'authentification remplacée",
    what: "L'application d'authentification de votre compte vient d'être remplacée : l'ancienne ne fonctionne plus.",
    ifNotYou: `${CHANGE_PASSWORD}, puis prévenez un super administrateur :`,
  },
  TOTP_RESET: {
    subject: "Application d'authentification réinitialisée",
    what: "L'application d'authentification de votre compte a été réinitialisée par un administrateur, et vos sessions ont été fermées. À la prochaine connexion, vous recevrez un code par mail, puis vous devrez activer une nouvelle application.",
    ifNotYou: `${CONTACT_SUPER_ADMIN}, et changez votre mot de passe :`,
  },
  ACCOUNT_UNBLOCKED_BY_ADMIN: {
    subject: 'Votre compte a été débloqué',
    what: 'Votre compte, bloqué après trop de tentatives de connexion, vient d’être débloqué par un administrateur. Vous pouvez de nouveau vous connecter avec votre mot de passe.',
    ifNotYou: `${CONTACT_SUPER_ADMIN}, et changez votre mot de passe :`,
  },
  ADMIN_REVOKED: {
    subject: 'Votre accès administrateur a été révoqué',
    what: 'Votre compte administrateur a été supprimé par un super administrateur. Vous ne pouvez plus vous connecter avec ce compte.',
    ifNotYou:
      'Si vous pensez qu’il s’agit d’une erreur, contactez un super administrateur.',
  },
  TWO_FACTOR_DISABLED: {
    subject: 'Double authentification désactivée',
    what: 'La double authentification vient d’être désactivée sur votre compte : la connexion ne demande plus que votre mot de passe.',
    ifNotYou: `${CHANGE_PASSWORD} :`,
  },
  PASSWORD_CHANGED: {
    subject: 'Votre mot de passe a été modifié',
    what: 'Le mot de passe de votre compte vient d’être modifié. Vos autres sessions ont été fermées.',
    ifNotYou:
      'Si ce n’est pas vous, réinitialisez votre mot de passe sans attendre :',
  },
};

const SOURCE_LABEL = {
  web: 'le site web',
  mobile: "l'application mobile",
} as const;

/**
 * Handler outbox pour `USER_SECURITY_NOTICE` : mail d'alerte au titulaire
 * après un changement de sécurité (cf. `SecurityNotifier`). Rejouer l'event
 * renvoie le même mail : sans conséquence.
 */
@Injectable()
export class UserSecurityNoticeHandler implements OutboxHandler<UserSecurityNoticePayload> {
  readonly type = OutboxEventType.USER_SECURITY_NOTICE;

  constructor(@Inject(MAILER_PORT) private readonly mailer: MailerPort) {}

  async handle(payload: UserSecurityNoticePayload): Promise<void> {
    const text = TEXTS[payload.kind];
    await this.mailer.send({
      to: { email: payload.email, name: payload.firstName },
      subject: text.subject,
      html: buildHtml(
        payload,
        text,
        `${process.env.FRONT_URL}/forgot-password`,
      ),
    });
  }
}

function buildHtml(
  payload: UserSecurityNoticePayload,
  text: NoticeText,
  resetUrl: string,
): string {
  // Un compte révoqué n'existe plus : pas de lien de réinitialisation.
  const link = payload.kind === 'ADMIN_REVOKED' ? [] : [plainUrl(resetUrl)];
  return renderEmail({
    title: text.subject,
    heading: `Bonjour ${payload.firstName}`,
    blocks: [
      paragraph(text.what),
      details([
        ['Date', formatMailDate(payload.occurredAt)],
        ['Depuis', SOURCE_LABEL[payload.source]],
      ]),
      paragraph(text.ifNotYou),
      ...link,
    ],
  });
}
