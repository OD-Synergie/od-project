import { User as PrismaUser, Role as PrismaRole } from '@od-project/db-schema';
import { User, UserPublic, Role } from '../entities/user';
import { UserEncryptionAdapter } from './user-encryption.adapter';

/**
 * Adapter Prisma <-> domain pour l'entité User.
 *
 * Tous les services qui lisent du Prisma doivent passer par cet adapter
 * (et NE JAMAIS retourner un type Prisma directement) — pour éviter la
 * fuite de la couche DB dans le métier.
 */
export class UserAdapter {
  /**
   * Mappe un PrismaUser brut (déjà déchiffré) vers le type domain User.
   * Pour un PrismaUser fraîchement lu (chiffré), utiliser `fromPrisma`.
   */
  static toDomain(prismaUser: PrismaUser): User {
    return {
      id: prismaUser.id,
      firstName: prismaUser.firstName,
      lastName: prismaUser.lastName,
      email: prismaUser.email,
      role: this.mapRole(prismaUser.role),
      isBlocked: prismaUser.isBlocked,
      tokenVersion: prismaUser.tokenVersion,
      twoFactorEnabled: prismaUser.twoFactorEnabled,
      twoFactorMethod: prismaUser.twoFactorMethod,
      isSuperAdmin: prismaUser.isSuperAdmin,
    };
  }

  /**
   * Lecture Prisma → domain : déchiffre les champs sensibles avant de mapper.
   * À utiliser systématiquement après une lecture brute Prisma.
   */
  static fromPrisma(prismaUser: PrismaUser): User {
    const decrypted = UserEncryptionAdapter.fromEncrypted({
      firstName: prismaUser.firstName,
      lastName: prismaUser.lastName,
      email: prismaUser.email,
    });
    return this.toDomain({ ...prismaUser, ...decrypted });
  }

  /**
   * Réduit un User à sa vue publique (sans isBlocked, tokenVersion ni les réglages du second facteur).
   * À utiliser systématiquement pour les réponses des endpoints publics.
   */
  static toPublic(user: User): UserPublic {
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
    };
  }

  /** ADMIN, sinon USER (rôle le moins privilégié). */
  static mapRole(prismaRole: PrismaRole): Role {
    return prismaRole === 'ADMIN' ? Role.ADMIN : Role.USER;
  }
}
