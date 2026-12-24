import { Inject, Injectable, Logger } from '@nestjs/common';
import { OutboxService } from '@od-project/nest-outbox';
import {
  AUDIT_OPTIONS,
  OutboxEventType,
  type AuditModuleOptions,
  type SecurityNoticeKindType,
  type TrackedUser,
  type UserSecurityNoticePayload,
} from './audit.types';

/**
 * Prévient le titulaire d'un compte, par mail, d'un changement de sécurité
 * (application d'authentification activée, remplacée ou réinitialisée,
 * compte débloqué ou révoqué par un administrateur, second facteur désactivé).
 *
 * Ne lève jamais : une panne de l'outbox ne doit pas faire échouer l'action
 * déjà faite (l'erreur est loguée). À appeler APRÈS l'action, hors de sa
 * transaction : une erreur dans une transaction PostgreSQL l'annulerait.
 */
@Injectable()
export class SecurityNotifier {
  private readonly logger = new Logger(SecurityNotifier.name);

  constructor(
    @Inject(AUDIT_OPTIONS) private readonly options: AuditModuleOptions,
    private readonly outbox: OutboxService,
  ) {}

  async notify(user: TrackedUser, kind: SecurityNoticeKindType): Promise<void> {
    const payload: UserSecurityNoticePayload = {
      userId: user.id,
      email: user.email,
      firstName: user.firstName,
      kind,
      occurredAt: new Date().toISOString(),
      source: this.options.source,
    };
    try {
      await this.outbox.enqueue(OutboxEventType.USER_SECURITY_NOTICE, payload);
    } catch (error) {
      this.logger.error(
        `Failed to enqueue security notice (${kind})`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
