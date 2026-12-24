/**
 * Port `MailerPort` — frontière I/O d'envoi de mail.
 *
 * Implémentations fournies dans ce package :
 * - `BrevoMailer` : POST direct vers l'API HTTP Brevo (fetch natif, pas de SDK).
 * - `InMemoryMailer` : collecte les envois en mémoire pour les tests.
 *
 * Le port est intentionnellement minimal et provider-agnostique pour permettre
 * un swap facile (Mailgun, SES, etc.) en réécrivant un nouvel adapter sans
 * toucher au code consommateur.
 */
export const MAILER_PORT = 'MailerPort';

export interface MailerRecipient {
  email: string;
  name?: string;
}

export interface MailerSendParams {
  to: MailerRecipient;
  subject: string;
  /** HTML inline (utilisé pour les mails techniques: verify-email, reset-password). */
  html?: string;
  /** Templating provider-side (Brevo `templateId`). Optionnel — non utilisé en HTML inline. */
  templateId?: number;
  /** Variables passées au template (Brevo `params`). Optionnel. */
  params?: Record<string, unknown>;
  /** Override de l'expéditeur si différent du défaut configuré dans le module. */
  from?: MailerRecipient;
}

export interface MailerSendResult {
  /** Identifiant message renvoyé par le provider, utile pour debug. */
  messageId?: string;
}

export interface MailerPort {
  send(params: MailerSendParams): Promise<MailerSendResult>;
}
