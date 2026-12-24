export {
  EMAIL_VERIFICATION_PRISMA_CLIENT,
  OutboxEventType,
  type UserEmailVerificationCodePayload,
  type PrismaLikeClient,
} from './email-verification.types';
export {
  EmailVerificationModule,
  type EmailVerificationModuleOptions,
} from './email-verification.module';
export { EmailVerificationService } from './services/email-verification.service';
export { EmailVerificationCodeService } from './services/email-verification-code.service';
export { EmailResendRateLimiter } from './services/email-resend-rate-limiter.service';
export { UserEmailVerificationCodeHandler } from './handlers/user-email-verification-code.handler';
export { EmailNotVerifiedException } from './exceptions/email-not-verified.exception';
export { InvalidVerificationCodeException } from './exceptions/invalid-verification-code.exception';
