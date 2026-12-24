import { encryptionOptionsFromEnv } from '@od-project/encryption';
import {
  AuditModule,
  UserNewDeviceHandler,
  UserSecurityNoticeHandler,
} from '@od-project/nest-audit';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { MailerModule, MailerModuleOptions } from '@od-project/nest-mailer';
import { OutboxModule } from '@od-project/nest-outbox';
import { UserEmailVerificationCodeHandler } from '@od-project/nest-email-verification';
import {
  UserPasswordResetHandler,
  UserPasswordResetCodeHandler,
  UserAdminInvitationHandler,
} from '@od-project/nest-password-reset';
import { UserLoginRecoveryCodeHandler } from '@od-project/nest-login-recovery';
import { UserTwoFactorCodeHandler } from '@od-project/nest-two-factor';
import { UsersModule } from '@features/users/users.module';
import { AuthModule } from '@features/auth/auth.module';
import { PrismaService } from '@db-prisma/prisma.service';
import { PrismaModule } from '@db-prisma/prisma.module';
import { HealthModule, throttleLimit } from '@od-project/nest-common';

function buildMailerOptions(): MailerModuleOptions {
  // Adapter sélectionné via env (cf. lib/env.ts). Validation : si 'brevo',
  // les BREVO_* sont obligatoires (refine Zod garantit qu'on n'arrive ici qu'avec
  // les vars présentes).
  const adapter = process.env.MAILER_ADAPTER as 'brevo' | 'in-memory';
  if (adapter === 'in-memory') {
    return { adapter: 'in-memory' };
  }
  return {
    adapter: 'brevo',
    apiKey: process.env.BREVO_API_KEY!,
    fromEmail: process.env.BREVO_FROM_EMAIL!,
    fromName: process.env.BREVO_FROM_NAME!,
  };
}

@Module({
  imports: [
    // PrismaModule est `@Global()` → PrismaService est résolvable depuis tout
    // module sans réimport, y compris les modules dynamiques externes qui
    // utilisent `useExisting: PrismaService` (ex: OutboxModule.forRoot).
    PrismaModule,
    ThrottlerModule.forRoot([
      {
        name: 'global',
        ttl: 60000,
        limit: throttleLimit('THROTTLE_GLOBAL_LIMIT'),
      },
    ]),
    MailerModule.forRoot(buildMailerOptions()),
    OutboxModule.forRoot({
      prismaProvider: PrismaService,
      // Le payload outbox (email, token/otp) est chiffré comme les données user.
      encryption: encryptionOptionsFromEnv(),
      handlers: [
        UserEmailVerificationCodeHandler,
        UserPasswordResetHandler,
        UserPasswordResetCodeHandler,
        UserAdminInvitationHandler,
        UserLoginRecoveryCodeHandler,
        UserTwoFactorCodeHandler,
        UserNewDeviceHandler,
        UserSecurityNoticeHandler,
      ],
      // Les handlers vivent dans `@od-project/nest-email-verification`,
      // `@od-project/nest-password-reset`, `@od-project/nest-login-recovery`,
      // `@od-project/nest-two-factor` et `@od-project/nest-audit`.
      // On les passe ici à OutboxModule.forRoot pour qu'ils soient enregistrés
      // comme providers et dispatchés sur leurs events respectifs. Ils
      // accèdent à `MAILER_PORT` via le module mailer global.
    }),
    // Journal d'audit (qui/quoi/quand/IP) : IP chiffrée + blind index, purge de
    // rétention quotidienne, lignes conservées après suppression du compte.
    AuditModule.forRoot({
      prismaProvider: PrismaService,
      source: 'mobile',
      encryption: encryptionOptionsFromEnv(),
      retentionDays: process.env.AUDIT_RETENTION_DAYS
        ? Number(process.env.AUDIT_RETENTION_DAYS)
        : undefined,
    }),
    UsersModule,
    AuthModule,
    HealthModule.forRoot({ prismaProvider: PrismaService }),
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
