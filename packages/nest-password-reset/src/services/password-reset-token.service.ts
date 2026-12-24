import { randomBytes, createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import {
  PASSWORD_RESET_PRISMA_CLIENT,
  PrismaLikeClient,
} from '../password-reset.types';

/**
 * Service de gestion des tokens de reset de mot de passe.
 * Pas de port : Prisma EST l'abstraction.
 *
 * Le token est généré côté serveur en 32 bytes random (64 hex chars), envoyé
 * en clair dans le mail à l'utilisateur, et stocké en DB **uniquement sous
 * forme de hash SHA-256**. Au reset, on hash le token reçu et on cherche par
 * `tokenHash` (unique).
 *
 * Validité par défaut : **1h** — plus court que verify-email (24h) car un
 * lien de reset de mot de passe est plus sensible (fenêtre d'attaque si le
 * mail fuite).
 */
@Injectable()
export class PasswordResetTokenService {
  private readonly TTL_MS = 60 * 60 * 1000;

  constructor(
    @Inject(PASSWORD_RESET_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
  ) {}

  generateToken(): { token: string; tokenHash: string } {
    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hash(token);
    return { token, tokenHash };
  }

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** Enregistre le lien et renvoie son échéance. */
  async create(
    userId: string,
    tokenHash: string,
    tx?: PrismaLikeClient,
  ): Promise<Date> {
    const client = tx ?? this.prisma;
    const expiresAt = new Date(Date.now() + this.TTL_MS);
    await client.passwordResetToken.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
      },
    });
    return expiresAt;
  }

  async findByHash(tokenHash: string) {
    return this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
      },
    });
  }

  /**
   * Consomme le token par une écriture conditionnelle (`usedAt` encore vide) :
   * deux requêtes simultanées avec le même lien ne peuvent pas le consommer
   * toutes les deux. Renvoie `false` s'il était déjà consommé.
   */
  async markUsed(id: string, tx?: PrismaLikeClient): Promise<boolean> {
    const client = tx ?? this.prisma;
    const { count } = await client.passwordResetToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return count === 1;
  }

  /** Vrai si un lien de ce compte est encore utilisable (ni consommé ni expiré). */
  async hasUsableToken(
    userId: string,
    tx?: PrismaLikeClient,
  ): Promise<boolean> {
    const client = tx ?? this.prisma;
    const usable = await client.passwordResetToken.count({
      where: { userId, usedAt: null, expiresAt: { gt: new Date() } },
    });
    return usable > 0;
  }

  /**
   * Invalide tous les tokens non-utilisés d'un user : après un reset réussi
   * (les autres liens en circulation ne doivent plus marcher) et avant
   * l'échange d'un code d'invitation contre un jeton.
   */
  async invalidateAllForUser(
    userId: string,
    tx?: PrismaLikeClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    await client.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
  }
}
