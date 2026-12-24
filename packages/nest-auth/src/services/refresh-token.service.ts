import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { AUTH_PRISMA_CLIENT } from '../auth.types';

/** Un refresh token tel que relu en base. */
export interface StoredRefreshToken {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** Refresh tokens en base, sous forme de hash. Pas de port : Prisma est l'abstraction. */
@Injectable()
export class RefreshTokenService {
  constructor(
    @Inject(AUTH_PRISMA_CLIENT) private readonly prisma: PrismaClient,
  ) {}

  async create(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.prisma.refreshToken.create({
      data: { userId, tokenHash, expiresAt },
    });
  }

  async findByTokenHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, revokedAt: true },
    });
  }

  /**
   * Révoque le jeton seulement s'il est encore actif, en une écriture
   * conditionnelle : de deux requêtes simultanées avec le même jeton, une
   * seule obtient `true`. `false` = déjà révoqué.
   */
  async revokeIfActive(tokenHash: string): Promise<boolean> {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  }

  async revokeAllByUserId(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
