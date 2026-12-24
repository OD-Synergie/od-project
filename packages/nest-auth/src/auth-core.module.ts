import { DynamicModule, Module, Type } from '@nestjs/common';
import { encryptionOptionsFromEnv } from '@od-project/encryption';
import { EmailVerificationModule } from '@od-project/nest-email-verification';
import { LoginRecoveryModule } from '@od-project/nest-login-recovery';
import { PasswordResetModule } from '@od-project/nest-password-reset';
import { TwoFactorModule } from '@od-project/nest-two-factor';
import { AUTH_PRISMA_CLIENT } from './auth.types';
import { AccountDeletionService } from './services/account-deletion.service';
import { Argon2PasswordService } from './services/argon2-password.service';
import { JwtTokenService } from './services/jwt-token.service';
import { PasswordConfirmationService } from './services/password-confirmation.service';
import { RefreshTokenService } from './services/refresh-token.service';
import { SessionService } from './services/session.service';

export interface AuthCoreModuleOptions {
  /** Classe du PrismaService de l'app, injectée par `useExisting`. */
  prismaProvider: Type<unknown>;
}

/** Nombre d'heures d'une variable d'environnement, `undefined` si absente. */
function optionalHours(value: string | undefined): number | undefined {
  return value ? Number(value) : undefined;
}

/**
 * Tout ce dont l'`AuthModule` d'une app a besoin : les modules des parcours
 * (vérification d'email, réinitialisation, récupération, second facteur),
 * réexportés, et les services de session, de mot de passe et de suppression.
 *
 * L'app fournit sa sous-classe d'`AuthCoreService`, sa garde (sous-classe
 * d'`AccessTokenGuard`) et ses contrôleurs. Les handlers de mails restent à
 * enregistrer dans son `OutboxModule.forRoot`.
 *
 * Lit l'environnement déjà validé par `createEnvValidator`. Requiert les
 * modules globaux `UsersModule`, `AuditModule`, `OutboxModule` et
 * `MailerModule`.
 */
@Module({})
export class AuthCoreModule {
  static forRoot({ prismaProvider }: AuthCoreModuleOptions): DynamicModule {
    const features = [
      EmailVerificationModule.forRoot({ prismaProvider }),
      PasswordResetModule.forRoot({ prismaProvider }),
      LoginRecoveryModule.forRoot({ prismaProvider }),
      TwoFactorModule.forRoot({
        prismaProvider,
        trustHours: optionalHours(process.env.TWO_FACTOR_TRUST_HOURS),
        adminTrustHours: optionalHours(
          process.env.TWO_FACTOR_ADMIN_TRUST_HOURS,
        ),
        totpIssuer: process.env.TOTP_ISSUER,
        encryption: encryptionOptionsFromEnv(),
      }),
    ];
    const services = [
      { provide: AUTH_PRISMA_CLIENT, useExisting: prismaProvider },
      { provide: 'TokenService', useClass: JwtTokenService },
      { provide: 'PasswordService', useClass: Argon2PasswordService },
      SessionService,
      PasswordConfirmationService,
      AccountDeletionService,
    ];
    return {
      module: AuthCoreModule,
      imports: features,
      providers: [RefreshTokenService, ...services],
      exports: [...features, ...services],
    };
  }
}
