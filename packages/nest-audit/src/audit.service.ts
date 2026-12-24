import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createEncryption, type Encryption } from '@od-project/encryption';
import {
  AUDIT_OPTIONS,
  AUDIT_PRISMA_CLIENT,
  DEFAULT_AUDIT_RETENTION_DAYS,
  type AuditEntry,
  type AuditModuleOptions,
  type AuditPrismaClient,
} from './audit.types';

const DAY_MS = 24 * 60 * 60 * 1000;
const IPV4_MAPPED_PREFIX = '::ffff:';

/**
 * Normalise une IP avant chiffrement/indexation : `::ffff:203.0.113.7` (IPv4
 * vue par un socket dual-stack) et `203.0.113.7` doivent donner le même index.
 */
export function normalizeIp(ip: string | undefined): string | undefined {
  const trimmed = ip?.trim().toLowerCase();
  if (!trimmed) return undefined;
  return trimmed.startsWith(IPV4_MAPPED_PREFIX)
    ? trimmed.slice(IPV4_MAPPED_PREFIX.length)
    : trimmed;
}

/**
 * Journal d'audit. Écriture seule depuis l'application (jamais de mise à jour),
 * suppression uniquement par la purge de rétention.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  private readonly cipher: Encryption;
  private readonly indexer: Encryption;
  private readonly retentionDays: number;

  constructor(
    @Inject(AUDIT_PRISMA_CLIENT) private readonly prisma: AuditPrismaClient,
    @Inject(AUDIT_OPTIONS) private readonly options: AuditModuleOptions,
  ) {
    this.cipher = createEncryption(options.encryption);
    // Le blind index est TOUJOURS réel, même en mode clair (comme `emailHash`) :
    // sinon la recherche par IP changerait de nature selon l'environnement.
    this.indexer = createEncryption({ ...options.encryption, enabled: true });
    this.retentionDays = options.retentionDays ?? DEFAULT_AUDIT_RETENTION_DAYS;
  }

  /**
   * Enregistre une action. N'échoue jamais côté appelant : une panne du journal
   * ne doit pas empêcher un utilisateur de se connecter. L'erreur est loguée.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: this.toRow(entry) });
    } catch (error) {
      this.logger.error(
        `Failed to write audit log (${entry.action})`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** Supprime les lignes plus anciennes que la durée de rétention. */
  @Cron('30 3 * * *')
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - this.retentionDays * DAY_MS);
    const { count } = await this.prisma.auditLog.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    return count;
  }

  /**
   * Blind index d'une IP, pour retrouver les lignes d'une IP donnée :
   * `prisma.auditLog.findMany({ where: { ipHash: service.ipHashFor(ip) } })`.
   */
  ipHashFor(ip: string): string {
    return this.indexer.blindIndex(normalizeIp(ip) ?? ip, 'ip');
  }

  /** Blind index d'un identifiant d'appareil (même usage que `ipHashFor`). */
  deviceHashFor(deviceId: string): string {
    return this.indexer.blindIndex(deviceId, 'device');
  }

  private ipFields(rawIp: string | undefined) {
    const ip = normalizeIp(rawIp);
    return {
      ip: ip ? this.cipher.encrypt(ip) : null,
      ipHash: ip ? this.indexer.blindIndex(ip, 'ip') : null,
    };
  }

  private toRow(entry: AuditEntry) {
    return {
      action: entry.action,
      source: this.options.source,
      actorUserId: entry.actorUserId ?? null,
      targetUserId: entry.targetUserId ?? null,
      ...this.ipFields(entry.ip),
      deviceHash: entry.deviceId ? this.deviceHashFor(entry.deviceId) : null,
    };
  }
}
