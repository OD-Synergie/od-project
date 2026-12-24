import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '@db-prisma/prisma.service';
import { logger } from '@od-project/nest-common';

/**
 * Fenêtre de conservation des codes et des liens : les quotas (5 codes par
 * compte sur 24 h) se comptent sur les lignes créées pendant cette fenêtre,
 * qui ne doivent donc pas être supprimées avant.
 */
export const TOKEN_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Lignes supprimées par table. Ces noms partent dans les journaux : aucun ne doit
 * contenir un mot que le logger refuse (`password`, `token`…).
 */
export interface TokenCleanupResult {
  emailVerificationCodes: number;
  resetCodes: number;
  recoveryCodes: number;
  twoFactorCodes: number;
  resetLinks: number;
  trustedDevices: number;
  sessions: number;
}

/**
 * Purge quotidienne des codes et jetons périmés (les tables grossiraient sans
 * fin). Lancée par web-back seul (propriétaire du schéma ; mobile-back partage
 * la base). Ne supprime que des lignes inutilisables :
 * - codes à 6 chiffres et liens de réinitialisation créés il y a plus de 24 h
 *   (expirés depuis longtemps : 5 min et 1 h ; 24 h pour garder les quotas) ;
 * - appareils de confiance et refresh tokens expirés. Les refresh tokens
 *   révoqués mais pas encore expirés restent : la détection de réutilisation
 *   s'appuie sur eux.
 */
@Injectable()
export class TokenCleanupService {
  constructor(private readonly prisma: PrismaService) {}

  @Cron('0 4 * * *')
  async scheduledPurge(): Promise<void> {
    try {
      const result = await this.purge();
      // Stryker disable next-line StringLiteral: message de log, non asserté (anti-bruit)
      logger.info('Expired codes and tokens purged', { ...result });
    } catch (error) {
      // Une panne ici ne doit pas faire tomber l'app : la purge suivante rattrape.
      logger.error('Purge of expired codes and tokens failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async purge(now = new Date()): Promise<TokenCleanupResult> {
    const createdBefore = {
      createdAt: { lt: new Date(now.getTime() - TOKEN_RETENTION_MS) },
    };
    const expired = { expiresAt: { lt: now } };
    const counts = await Promise.all([
      this.prisma.emailVerificationCode.deleteMany({ where: createdBefore }),
      this.prisma.passwordResetCode.deleteMany({ where: createdBefore }),
      this.prisma.loginRecoveryCode.deleteMany({ where: createdBefore }),
      this.prisma.twoFactorCode.deleteMany({ where: createdBefore }),
      this.prisma.passwordResetToken.deleteMany({ where: createdBefore }),
      this.prisma.trustedDevice.deleteMany({ where: expired }),
      this.prisma.refreshToken.deleteMany({ where: expired }),
    ]);
    const [
      emailVerificationCodes,
      resetCodes,
      recoveryCodes,
      twoFactorCodes,
      resetLinks,
      trustedDevices,
      sessions,
    ] = counts.map((c) => c.count);
    return {
      emailVerificationCodes,
      resetCodes,
      recoveryCodes,
      twoFactorCodes,
      resetLinks,
      trustedDevices,
      sessions,
    };
  }
}
