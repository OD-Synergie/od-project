export {
  MAILER_PORT,
  type MailerPort,
  type MailerSendParams,
  type MailerSendResult,
  type MailerRecipient,
} from './mailer.port';
export { MailerModule, type MailerModuleOptions } from './mailer.module';
export {
  BrevoMailer,
  BrevoApiError,
  type BrevoMailerOptions,
} from './adapters/brevo.mailer';
export { InMemoryMailer } from './adapters/in-memory.mailer';
export {
  PerKeyRateLimiter,
  hashedEmailKey,
} from './rate-limit/per-key-rate-limiter';
export {
  button,
  code,
  details,
  divider,
  escapeHtml,
  footnote,
  formatMailDate,
  note,
  paragraph,
  plainUrl,
  renderEmail,
  type EmailBlock,
} from './template/email-template';
