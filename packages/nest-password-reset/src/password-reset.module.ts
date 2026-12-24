import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { PasswordResetService } from './services/password-reset.service';
import { PasswordResetTokenService } from './services/password-reset-token.service';
import { PasswordResetCodeService } from './services/password-reset-code.service';
import { UserPasswordResetCodeHandler } from './handlers/user-password-reset-code.handler';
import { PasswordResetRequestRateLimiter } from './services/password-reset-request-rate-limiter.service';
import { UserPasswordResetHandler } from './handlers/user-password-reset.handler';
import { UserAdminInvitationHandler } from './handlers/user-admin-invitation.handler';
import { PASSWORD_RESET_PRISMA_CLIENT } from './password-reset.types';

export interface PasswordResetModuleOptions {
  /**
   * Classe du PrismaService du consumer (typiquement `PrismaService` qui
   * étend `PrismaClient`). Le module l'injecte via `useExisting` pour
   * partager la même connexion que le reste de l'app.
   */
  prismaProvider: Type<unknown>;
}

/**
 * Module dynamique du flow reset de mot de passe.
 *
 * Usage côté app (typiquement dans `AuthModule`) :
 * ```ts
 * @Module({
 *   imports: [
 *     PasswordResetModule.forRoot({ prismaProvider: PrismaService }),
 *   ],
 * })
 * export class AuthModule {}
 * ```
 *
 * Et dans `AppModule`, brancher le handler dans `OutboxModule.forRoot` :
 * ```ts
 * OutboxModule.forRoot({
 *   prismaProvider: PrismaService,
 *   handlers: [UserEmailVerificationCodeHandler, UserPasswordResetHandler],
 * })
 * ```
 *
 * Les deux handlers sont à enregistrer dans CHAQUE app : les backs partagent
 * l'outbox, et un event sans handler est marqué FAILED.
 *
 * Le module exporte `PasswordResetService`, `PasswordResetRequestRateLimiter`,
 * `UserPasswordResetHandler` et `UserPasswordResetCodeHandler` — l'app peut tous les injecter par DI.
 *
 * Requis côté consumer :
 * - `MailerModule.forRoot(...)` global (cf. `@od-project/nest-mailer`) — le
 *   handler injecte `MAILER_PORT`
 * - `OutboxModule.forRoot(...)` global (cf. `@od-project/nest-outbox`) — le
 *   service injecte `OutboxService`
 * - Schéma Prisma avec `PasswordResetToken` et `PasswordResetCode`
 */
@Module({})
export class PasswordResetModule {
  static forRoot(options: PasswordResetModuleOptions): DynamicModule {
    const prismaProvider: Provider = {
      provide: PASSWORD_RESET_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };

    return {
      module: PasswordResetModule,
      providers: [
        prismaProvider,
        PasswordResetTokenService,
        PasswordResetCodeService,
        PasswordResetRequestRateLimiter,
        PasswordResetService,
        UserPasswordResetHandler,
        UserPasswordResetCodeHandler,
        UserAdminInvitationHandler,
      ],
      exports: [
        PasswordResetService,
        PasswordResetRequestRateLimiter,
        UserPasswordResetHandler,
        UserPasswordResetCodeHandler,
        UserAdminInvitationHandler,
      ],
    };
  }
}
