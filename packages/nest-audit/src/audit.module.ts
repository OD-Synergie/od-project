import { DynamicModule, Module, Provider } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditService } from './audit.service';
import { LoginTracker } from './login-tracker.service';
import { UserNewDeviceHandler } from './handlers/user-new-device.handler';
import { UserSecurityNoticeHandler } from './handlers/user-security-notice.handler';
import { SecurityNotifier } from './security-notifier.service';
import {
  AUDIT_OPTIONS,
  AUDIT_PRISMA_CLIENT,
  type AuditModuleOptions,
} from './audit.types';

/**
 * Module dynamique du journal d'audit (global : `AuditService` est injectable
 * partout sans réimport).
 *
 * Usage côté app :
 * ```ts
 * AuditModule.forRoot({
 *   prismaProvider: PrismaService,
 *   source: 'web',
 *   encryption: encryptionOptionsFromEnv(),
 *   retentionDays: Number(process.env.AUDIT_RETENTION_DAYS ?? 365),
 * })
 * ```
 *
 * Requis côté consumer : schéma Prisma avec `AuditLog`, les variables de
 * chiffrement (`BLIND_INDEX_KEY` toujours requise pour l'index d'IP),
 * `MailerModule` et `OutboxModule` globaux, et `UserNewDeviceHandler` (alerte
 * "nouvel appareil") ainsi que `UserSecurityNoticeHandler` (alertes de
 * sécurité, `SecurityNotifier`) passés à `OutboxModule.forRoot({ handlers })`
 * dans CHAQUE back : l'outbox est partagée.
 */
@Module({})
export class AuditModule {
  static forRoot(options: AuditModuleOptions): DynamicModule {
    const prismaProvider: Provider = {
      provide: AUDIT_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };

    return {
      module: AuditModule,
      global: true,
      imports: [ScheduleModule.forRoot()],
      providers: [
        prismaProvider,
        { provide: AUDIT_OPTIONS, useValue: options },
        AuditService,
        LoginTracker,
        SecurityNotifier,
        UserNewDeviceHandler,
        UserSecurityNoticeHandler,
      ],
      exports: [
        AuditService,
        LoginTracker,
        SecurityNotifier,
        UserNewDeviceHandler,
        UserSecurityNoticeHandler,
      ],
    };
  }
}
