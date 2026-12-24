import { createHash, randomInt } from 'node:crypto';
import type { Prisma, PrismaClient } from '@od-project/db-schema';

export type PrismaLikeClient = PrismaClient | Prisma.TransactionClient;

/** Un code encore actif, tel que relu en base. */
export interface ActiveCode {
  id: string;
  codeHash: string;
  expiresAt: Date;
}

interface CodeWhere {
  id?: string;
  userId?: string;
  usedAt?: null;
  createdAt?: { gte: Date };
  expiresAt?: { gt: Date };
  failedAttempts?: { lt: number };
}

/** Ce que les tables de codes à 6 chiffres ont en commun (délégué Prisma). */
export interface OneTimeCodeTable {
  create(args: {
    data: { userId: string; codeHash: string; expiresAt: Date };
  }): PromiseLike<unknown>;
  findFirst(args: {
    where: CodeWhere;
    orderBy: { createdAt: 'desc' };
    select: { id: true; codeHash: true; expiresAt: true };
  }): PromiseLike<ActiveCode | null>;
  count(args: { where: CodeWhere }): PromiseLike<number>;
  updateMany(args: {
    where: CodeWhere;
    data: { usedAt: Date } | { failedAttempts: { increment: number } };
  }): PromiseLike<{ count: number }>;
}

/** Validité d'un code : il est saisi dans la foulée de la demande. */
export const CODE_TTL_MS = 5 * 60 * 1000;
/** Essais autorisés par code, y compris depuis plusieurs IP. */
export const MAX_CODE_ATTEMPTS = 3;
/**
 * Codes émis par compte sur 24 h glissantes : avec 3 essais par code, au plus
 * 15 essais par jour, ce qui rend un code à 6 chiffres impossible à deviner.
 */
export const MAX_CODES_PER_DAY = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Codes à 6 chiffres envoyés par mail : règles communes à la vérification
 * d'email, à la réinitialisation du mot de passe, à la récupération de
 * connexion et au second facteur. Chaque flux a sa table et n'en fournit que
 * l'accès (`table`).
 *
 * Seul le hash SHA-256 du code est stocké. Il n'est pas unique en base (un
 * million de valeurs possibles) : toute recherche est limitée à un `userId`.
 */
export abstract class OneTimeCodeService {
  protected constructor(private readonly prisma: PrismaClient) {}

  /** La table des codes de ce flux, sur le client ou la transaction donnée. */
  protected abstract table(client: PrismaLikeClient): OneTimeCodeTable;

  generateCode(): { code: string; codeHash: string } {
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    return { code, codeHash: this.hash(code) };
  }

  hash(code: string): string {
    return createHash('sha256').update(code).digest('hex');
  }

  /**
   * Remplace les codes en cours du compte par un nouveau. Renvoie le code en
   * clair (à mettre dans le mail) et son échéance.
   */
  async issue(
    userId: string,
    tx: PrismaLikeClient,
  ): Promise<{ code: string; expiresAt: Date }> {
    await this.invalidateAllForUser(userId, tx);
    const { code, codeHash } = this.generateCode();
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await this.table(tx).create({ data: { userId, codeHash, expiresAt } });
    return { code, expiresAt };
  }

  /** Vrai si le compte a déjà reçu `MAX_CODES_PER_DAY` codes sur 24 h. */
  async isDailyQuotaReached(
    userId: string,
    tx: PrismaLikeClient = this.prisma,
  ): Promise<boolean> {
    const since = new Date(Date.now() - DAY_MS);
    const issued = await this.table(tx).count({
      where: { userId, createdAt: { gte: since } },
    });
    return issued >= MAX_CODES_PER_DAY;
  }

  /**
   * Vrai si le compte a un code encore utilisable : non consommé, non expiré
   * et avec des essais restants.
   */
  async hasUsableCode(
    userId: string,
    tx: PrismaLikeClient = this.prisma,
  ): Promise<boolean> {
    const usable = await this.table(tx).count({
      where: {
        userId,
        usedAt: null,
        expiresAt: { gt: new Date() },
        failedAttempts: { lt: MAX_CODE_ATTEMPTS },
      },
    });
    return usable > 0;
  }

  /**
   * Le code actif du compte s'il correspond à `code`, sinon `null` (aucun code,
   * expiré, épuisé ou faux). Un essai est décompté avant la comparaison. Le
   * code n'est pas encore consommé : appeler `markUsed`.
   */
  async match(userId: string, code: string): Promise<ActiveCode | null> {
    const active = await this.table(this.prisma).findFirst({
      where: { userId, usedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, codeHash: true, expiresAt: true },
    });
    if (!active || !(await this.mayTry(active))) return null;
    return this.hash(code) === active.codeHash ? active : null;
  }

  private async mayTry(active: ActiveCode): Promise<boolean> {
    if (active.expiresAt < new Date()) return false;
    return this.consumeAttempt(active.id);
  }

  /**
   * Consomme le code par une écriture conditionnelle : deux requêtes
   * simultanées avec le bon code ne l'utilisent pas toutes les deux.
   */
  async markUsed(
    id: string,
    tx: PrismaLikeClient = this.prisma,
  ): Promise<boolean> {
    const { count } = await this.table(tx).updateMany({
      where: { id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return count === 1;
  }

  /** Invalide les codes non utilisés du compte. */
  async invalidateAllForUser(
    userId: string,
    tx: PrismaLikeClient = this.prisma,
  ): Promise<void> {
    await this.table(tx).updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
  }

  /**
   * Décompte un essai par une écriture conditionnelle : des requêtes
   * simultanées ne dépassent pas le plafond. `false` si le code est épuisé ou
   * déjà consommé.
   */
  private async consumeAttempt(id: string): Promise<boolean> {
    const { count } = await this.table(this.prisma).updateMany({
      where: { id, usedAt: null, failedAttempts: { lt: MAX_CODE_ATTEMPTS } },
      data: { failedAttempts: { increment: 1 } },
    });
    return count === 1;
  }
}
