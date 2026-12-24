import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import {
  TWO_FACTOR_OPTIONS,
  TWO_FACTOR_PRISMA_CLIENT,
  PrismaLikeClient,
  TwoFactorOptions,
} from '../two-factor.types';

/**
 * Appareils dispensés du second facteur après un code réussi.
 *
 * Le client reçoit un jeton aléatoire de 256 bits (cookie HttpOnly côté web,
 * trousseau côté mobile) ; seul son hash SHA-256 est en base. Le jeton est
 * dédié à cet usage : l'identifiant d'appareil du journal d'audit, lui, n'est
 * qu'un indice falsifiable et ne dispense jamais du second facteur.
 */
@Injectable()
export class TrustedDeviceService {
  constructor(
    @Inject(TWO_FACTOR_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
    @Inject(TWO_FACTOR_OPTIONS)
    private readonly options: TwoFactorOptions,
  ) {}

  /**
   * Durée de la dispense, en millisecondes : plus courte pour un
   * administrateur (`adminTrustHours`) que pour un utilisateur.
   */
  ttlMsFor(role: string): number {
    const hours =
      role === 'ADMIN' ? this.options.adminTrustHours : this.options.trustHours;
    return hours * 60 * 60 * 1000;
  }

  /**
   * Enregistre un appareil de confiance et renvoie son jeton (à confier au
   * client) avec la durée de la dispense. Supprime au passage les dispenses
   * expirées du compte ; celles des comptes inactifs partent avec la purge
   * quotidienne de web-back.
   */
  async trust(subject: {
    id: string;
    role: string;
  }): Promise<{ token: string; ttlMs: number }> {
    const userId = subject.id;
    const ttlMs = this.ttlMsFor(subject.role);
    const token = randomBytes(32).toString('hex');
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.trustedDevice.deleteMany({
        where: { userId, expiresAt: { lt: now } },
      }),
      this.prisma.trustedDevice.create({
        data: {
          userId,
          tokenHash: this.hash(token),
          expiresAt: new Date(now.getTime() + ttlMs),
        },
      }),
    ]);
    return { token, ttlMs };
  }

  /** Vrai si ce jeton désigne un appareil de confiance non expiré de CE compte. */
  async isTrusted(userId: string, token: string | undefined): Promise<boolean> {
    if (!token) return false;
    const device = await this.prisma.trustedDevice.findUnique({
      where: { tokenHash: this.hash(token) },
      select: { userId: true, expiresAt: true },
    });
    return (
      device !== null &&
      device.userId === userId &&
      device.expiresAt > new Date()
    );
  }

  /** Retire toutes les dispenses du compte (mot de passe changé, déblocage…). */
  async revokeAll(userId: string, tx?: PrismaLikeClient): Promise<void> {
    const client = tx ?? this.prisma;
    await client.trustedDevice.deleteMany({ where: { userId } });
  }

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
