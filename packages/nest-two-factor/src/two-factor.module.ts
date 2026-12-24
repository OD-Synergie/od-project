import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { TwoFactorService } from './services/two-factor.service';
import { TwoFactorCodeService } from './services/two-factor-code.service';
import { TrustedDeviceService } from './services/trusted-device.service';
import { TwoFactorResendRateLimiter } from './services/two-factor-resend-rate-limiter.service';
import { TotpService } from './services/totp.service';
import { UserTwoFactorCodeHandler } from './handlers/user-two-factor-code.handler';
import type { EncryptionOptions } from '@od-project/encryption';
import {
  DEFAULT_ADMIN_TRUST_HOURS,
  DEFAULT_TOTP_ISSUER,
  DEFAULT_TRUST_HOURS,
  TWO_FACTOR_OPTIONS,
  TWO_FACTOR_PRISMA_CLIENT,
  TwoFactorOptions,
} from './two-factor.types';

export interface TwoFactorModuleOptions {
  /** Classe du PrismaService de l'app, injectée par `useExisting`. */
  prismaProvider: Type<unknown>;
  /** Dispense accordée à l'appareil d'un utilisateur (défaut 18 h). */
  trustHours?: number;
  /** Dispense accordée à l'appareil d'un administrateur (défaut 9 h). */
  adminTrustHours?: number;
  /** Émetteur affiché par l'application d'authentification. */
  totpIssuer?: string;
  /** Chiffrement du secret TOTP : `encryptionOptionsFromEnv()`. */
  encryption: EncryptionOptions;
}

/**
 * Second facteur de connexion.
 *
 * Dans l'`AuthModule` de l'app :
 * ```ts
 * TwoFactorModule.forRoot({
 *   prismaProvider: PrismaService,
 *   trustHours: 18,
 *   adminTrustHours: 9,
 *   encryption: encryptionOptionsFromEnv(),
 * })
 * ```
 * et dans `AppModule`, ajouter `UserTwoFactorCodeHandler` aux handlers de
 * `OutboxModule.forRoot`.
 *
 * Requis : `MailerModule` et `OutboxModule` globaux, schéma Prisma avec
 * `TwoFactorCode`, `TrustedDevice` et `TotpCredential`.
 */
@Module({})
export class TwoFactorModule {
  static forRoot(options: TwoFactorModuleOptions): DynamicModule {
    const prismaProvider: Provider = {
      provide: TWO_FACTOR_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };
    const resolved: TwoFactorOptions = {
      trustHours: options.trustHours ?? DEFAULT_TRUST_HOURS,
      adminTrustHours: options.adminTrustHours ?? DEFAULT_ADMIN_TRUST_HOURS,
      totpIssuer: options.totpIssuer ?? DEFAULT_TOTP_ISSUER,
      encryption: options.encryption,
    };

    return {
      module: TwoFactorModule,
      providers: [
        prismaProvider,
        { provide: TWO_FACTOR_OPTIONS, useValue: resolved },
        TwoFactorCodeService,
        TrustedDeviceService,
        TwoFactorResendRateLimiter,
        TotpService,
        TwoFactorService,
        UserTwoFactorCodeHandler,
      ],
      exports: [
        TwoFactorService,
        TotpService,
        TrustedDeviceService,
        TwoFactorResendRateLimiter,
        UserTwoFactorCodeHandler,
      ],
    };
  }
}
