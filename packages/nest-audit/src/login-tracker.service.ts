import { Inject, Injectable, Logger } from '@nestjs/common';
import { OutboxService } from '@od-project/nest-outbox';
import { AuditService } from './audit.service';
import {
  AUDIT_OPTIONS,
  AUDIT_PRISMA_CLIENT,
  AuditAction,
  NEW_DEVICE_ALERT_COOLDOWN_MS,
  OutboxEventType,
  type AuditModuleOptions,
  type AuditPrismaClient,
  type TrackedUser,
  type UserNewDeviceLoginPayload,
} from './audit.types';

const LOGIN_ACTIONS = [
  AuditAction.LOGIN_SUCCESS,
  AuditAction.LOGIN_RECOVERY_SUCCESS,
];

export interface LoginTrackingArgs {
  action:
    | typeof AuditAction.LOGIN_SUCCESS
    | typeof AuditAction.LOGIN_RECOVERY_SUCCESS;
  user: TrackedUser;
  ip?: string;
  deviceId?: string;
}

/**
 * Journalise une connexion réussie ET prévient l'utilisateur par mail quand elle
 * vient d'un appareil et d'une IP encore jamais vus pour son compte.
 *
 * Règle (volontairement discrète pour éviter la fatigue d'alerte) : alerte
 * seulement si ni l'appareil NI l'IP n'apparaissent dans ses connexions passées ;
 * jamais à la toute première connexion ; au plus une alerte par heure et par
 * compte ; jamais bloquant (une panne ici ne doit pas empêcher de se connecter).
 */
@Injectable()
export class LoginTracker {
  private readonly logger = new Logger(LoginTracker.name);

  constructor(
    @Inject(AUDIT_PRISMA_CLIENT) private readonly prisma: AuditPrismaClient,
    @Inject(AUDIT_OPTIONS) private readonly options: AuditModuleOptions,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async recordLogin(args: LoginTrackingArgs): Promise<void> {
    // Évalué AVANT d'écrire la ligne courante, sinon elle se reconnaîtrait elle-même.
    const isNew = await this.safely(() => this.isNewDevice(args), false);
    await this.audit.record({
      action: args.action,
      actorUserId: args.user.id,
      ip: args.ip,
      deviceId: args.deviceId,
    });
    if (isNew) await this.safely(() => this.alert(args), undefined);
  }

  /** `true` si ni l'appareil ni l'IP n'ont déjà servi à se connecter à ce compte. */
  async isNewDevice(args: LoginTrackingArgs): Promise<boolean> {
    const base = { actorUserId: args.user.id, action: { in: LOGIN_ACTIONS } };
    const hadLogin = await this.prisma.auditLog.findFirst({
      where: base,
      select: { id: true },
    });
    if (!hadLogin) return false;
    const known = this.knownSignals(args);
    if (known.length === 0) return false;
    const seen = await this.prisma.auditLog.findFirst({
      where: { ...base, OR: known },
      select: { id: true },
    });
    return seen === null;
  }

  private knownSignals({ ip, deviceId }: LoginTrackingArgs) {
    const signals: Array<{ deviceHash: string } | { ipHash: string }> = [];
    if (deviceId)
      signals.push({ deviceHash: this.audit.deviceHashFor(deviceId) });
    if (ip) signals.push({ ipHash: this.audit.ipHashFor(ip) });
    return signals;
  }

  private async alert(args: LoginTrackingArgs): Promise<void> {
    if (await this.alertedRecently(args.user.id)) return;
    const payload: UserNewDeviceLoginPayload = {
      userId: args.user.id,
      email: args.user.email,
      firstName: args.user.firstName,
      ip: args.ip,
      occurredAt: new Date().toISOString(),
      source: this.options.source,
    };
    await this.outbox.enqueue(OutboxEventType.USER_NEW_DEVICE_LOGIN, payload);
    await this.audit.record({
      action: AuditAction.NEW_DEVICE_ALERT_SENT,
      actorUserId: args.user.id,
      ip: args.ip,
      deviceId: args.deviceId,
    });
  }

  private async alertedRecently(userId: string): Promise<boolean> {
    const since = new Date(Date.now() - NEW_DEVICE_ALERT_COOLDOWN_MS);
    const recent = await this.prisma.auditLog.findFirst({
      where: {
        actorUserId: userId,
        action: AuditAction.NEW_DEVICE_ALERT_SENT,
        createdAt: { gt: since },
      },
      select: { id: true },
    });
    return recent !== null;
  }

  private async safely<T>(run: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await run();
    } catch (error) {
      this.logger.error(
        'New-device detection failed',
        error instanceof Error ? error.stack : String(error),
      );
      return fallback;
    }
  }
}
