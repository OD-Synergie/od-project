import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { EmailVerificationService } from './services/email-verification.service';
import { EmailVerificationCodeService } from './services/email-verification-code.service';
import { EmailResendRateLimiter } from './services/email-resend-rate-limiter.service';
import { UserEmailVerificationCodeHandler } from './handlers/user-email-verification-code.handler';
import { EMAIL_VERIFICATION_PRISMA_CLIENT } from './email-verification.types';

export interface EmailVerificationModuleOptions {
  /**
   * Classe du PrismaService du consumer (typiquement `PrismaService` qui
   * étend `PrismaClient`). Le module l'injecte via `useExisting` pour
   * partager la même connexion que le reste de l'app.
   */
  prismaProvider: Type<unknown>;
}

/**
 * Module dynamique du flow verify-email.
 *
 * Usage côté app (typiquement dans `AuthModule`) :
 * ```ts
 * @Module({
 *   imports: [
 *     EmailVerificationModule.forRoot({ prismaProvider: PrismaService }),
 *   ],
 * })
 * export class AuthModule {}
 * ```
 *
 * Et dans `AppModule`, brancher le handler dans `OutboxModule.forRoot` :
 * ```ts
 * OutboxModule.forRoot({
 *   prismaProvider: PrismaService,
 *   handlers: [UserEmailVerificationCodeHandler],
 * })
 * ```
 *
 * Vérification par code à 6 chiffres (`issueCode`/`verifyCode`/`resendCode`).
 *
 * Le module exporte `EmailVerificationService`, `EmailResendRateLimiter` et
 * `UserEmailVerificationCodeHandler` — l'app peut tous les injecter par DI.
 *
 * Requis côté consumer :
 * - `MailerModule.forRoot(...)` global (cf. `@od-project/nest-mailer`) — le
 *   handler injecte `MAILER_PORT`
 * - `OutboxModule.forRoot(...)` global (cf. `@od-project/nest-outbox`) — le
 *   service injecte `OutboxService`
 * - Schéma Prisma avec `EmailVerificationCode` + `User.emailVerifiedAt`
 */
@Module({})
export class EmailVerificationModule {
  static forRoot(options: EmailVerificationModuleOptions): DynamicModule {
    const prismaProvider: Provider = {
      provide: EMAIL_VERIFICATION_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };

    return {
      module: EmailVerificationModule,
      providers: [
        prismaProvider,
        EmailVerificationCodeService,
        EmailResendRateLimiter,
        EmailVerificationService,
        UserEmailVerificationCodeHandler,
      ],
      exports: [
        EmailVerificationService,
        EmailResendRateLimiter,
        UserEmailVerificationCodeHandler,
      ],
    };
  }
}
