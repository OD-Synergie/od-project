import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { LoginRecoveryService } from './services/login-recovery.service';
import { LoginRecoveryCodeService } from './services/login-recovery-code.service';
import { LoginRecoveryRequestRateLimiter } from './services/login-recovery-request-rate-limiter.service';
import { UserLoginRecoveryCodeHandler } from './handlers/user-login-recovery-code.handler';
import { LOGIN_RECOVERY_PRISMA_CLIENT } from './login-recovery.types';

export interface LoginRecoveryModuleOptions {
  /**
   * Classe du PrismaService du consumer (typiquement `PrismaService` qui
   * étend `PrismaClient`). Le module l'injecte via `useExisting` pour
   * partager la même connexion que le reste de l'app.
   */
  prismaProvider: Type<unknown>;
}

/**
 * Module dynamique du flow de récupération de connexion par code email.
 *
 * Usage côté app (typiquement dans `AuthModule`) :
 * ```ts
 * @Module({
 *   imports: [
 *     LoginRecoveryModule.forRoot({ prismaProvider: PrismaService }),
 *   ],
 * })
 * export class AuthModule {}
 * ```
 *
 * Et dans `AppModule`, brancher le handler dans `OutboxModule.forRoot` :
 * ```ts
 * OutboxModule.forRoot({
 *   prismaProvider: PrismaService,
 *   handlers: [UserEmailVerificationCodeHandler, UserPasswordResetHandler, UserLoginRecoveryCodeHandler],
 * })
 * ```
 *
 * Le module exporte `LoginRecoveryService`, `LoginRecoveryRequestRateLimiter`
 * et `UserLoginRecoveryCodeHandler` — l'app peut tous les injecter par DI.
 *
 * Requis côté consumer :
 * - `MailerModule.forRoot(...)` global (cf. `@od-project/nest-mailer`) — le
 *   handler injecte `MAILER_PORT`
 * - `OutboxModule.forRoot(...)` global (cf. `@od-project/nest-outbox`) — le
 *   service injecte `OutboxService`
 * - Schéma Prisma avec `LoginRecoveryCode`
 */
@Module({})
export class LoginRecoveryModule {
  static forRoot(options: LoginRecoveryModuleOptions): DynamicModule {
    const prismaProvider: Provider = {
      provide: LOGIN_RECOVERY_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };

    return {
      module: LoginRecoveryModule,
      providers: [
        prismaProvider,
        LoginRecoveryCodeService,
        LoginRecoveryRequestRateLimiter,
        LoginRecoveryService,
        UserLoginRecoveryCodeHandler,
      ],
      exports: [
        LoginRecoveryService,
        LoginRecoveryRequestRateLimiter,
        UserLoginRecoveryCodeHandler,
      ],
    };
  }
}
