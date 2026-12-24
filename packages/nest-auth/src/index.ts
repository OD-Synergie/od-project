export { AuthCoreModule, type AuthCoreModuleOptions } from './auth-core.module';
export { AuthCoreService } from './services/auth-core.service';
export {
  SessionService,
  REFRESH_REUSE_GRACE_MS,
} from './services/session.service';
export { RefreshTokenService } from './services/refresh-token.service';
export { PasswordConfirmationService } from './services/password-confirmation.service';
export { AccountDeletionService } from './services/account-deletion.service';
export { JwtTokenService } from './services/jwt-token.service';
export { Argon2PasswordService } from './services/argon2-password.service';
export { tokenLifetimes } from './config/token-lifetimes';
export {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from './guards/access-token.guard';
export { CurrentUser } from './decorators/current-user.decorator';
export {
  AdminAccountProtectedException,
  CannotDeleteOtherAccountException,
  InvalidCredentialsException,
  InvalidCurrentPasswordException,
} from './exceptions/auth.exceptions';
export type { PasswordService } from './ports/password-service.port';
export type { JwtPayload, TokenService } from './ports/token-service.port';
export {
  AUTH_PRISMA_CLIENT,
  type AuditContext,
  type AuthenticatedProfile,
  type LoginResult,
  type MailRecipient,
  type PasswordResetResult,
  type SessionResult,
  type TwoFactorChallengeResult,
  type TwoFactorStatus,
  type VerifiedSessionResult,
} from './auth.types';
