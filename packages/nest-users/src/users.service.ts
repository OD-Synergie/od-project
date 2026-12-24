import { Inject, Injectable } from '@nestjs/common';
import { OutboxService } from '@od-project/nest-outbox';
import type { PrismaClient, Prisma } from '@od-project/db-schema';
import { Role, User, UserInfos } from './entities/user';
import { UserAdapter } from './adapters/user.adapter';
import { UserInfosAdapter } from './adapters/user-infos.adapter';
import { UserEncryptionAdapter } from './adapters/user-encryption.adapter';
import { UserNotFoundException } from './exceptions/user-not-found.exception';
import { DuplicateEmailException } from './exceptions/duplicate-email.exception';
import { LastAdminException } from './exceptions/last-admin.exception';
import { LastSuperAdminException } from './exceptions/last-super-admin.exception';
import {
  USERS_PAGE_SIZE,
  USERS_PRISMA_CLIENT,
  type UsersPage,
} from './users.types';

/**
 * Service principal pour la feature `users`.
 *
 * Source de vérité pour toutes les opérations CRUD sur l'entité `User` (base).
 * Les autres features (auth, admin, payment...) consomment ce service via DI :
 *   imports: [UsersModule.forRoot({ prismaProvider: PrismaService })],
 *
 * Pattern adapter : aucun type Prisma ne sort de ce fichier. Toutes les méthodes
 * retournent des types domain (`User`, `UserInfos`). Le mapping est délégué aux
 * adapters dans `adapters/`.
 */
@Injectable()
export class UsersService {
  constructor(
    @Inject(USERS_PRISMA_CLIENT) private readonly prisma: PrismaClient,
    private readonly outbox: OutboxService,
  ) {}

  // ============================================
  // Lecture
  // ============================================

  async findUserById(id: string): Promise<User | null> {
    const found = await this.prisma.user.findUnique({ where: { id } });
    return found ? UserAdapter.fromPrisma(found) : null;
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const emailHash = UserEncryptionAdapter.emailHashForSearch(email);
    const user = await this.prisma.user.findUnique({
      where: { emailHash },
    });
    return user ? UserAdapter.fromPrisma(user) : null;
  }

  /**
   * Variante avec password — utilisée uniquement par le login flow.
   * Le password reste dans le retour mais n'est jamais exposé à l'API publique.
   */
  async findUserByEmailWithPassword(
    email: string,
  ): Promise<(User & { password: string }) | null> {
    const emailHash = UserEncryptionAdapter.emailHashForSearch(email);
    const user = await this.prisma.user.findUnique({
      where: { emailHash },
    });
    if (!user) return null;
    return { ...UserAdapter.fromPrisma(user), password: user.password };
  }

  /**
   * Hash du mot de passe d'un user (pour une ré-authentification sensible,
   * ex. suppression de compte). `null` si le user n'existe pas.
   */
  async findPasswordHashById(id: string): Promise<string | null> {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: { password: true },
    });
    return row?.password ?? null;
  }

  /**
   * Une page de comptes, du plus récent au plus ancien. Noms et emails sont
   * chiffrés : la base ne peut ni les trier ni y chercher un fragment, seulement
   * retrouver une adresse exacte (`email`) par son blind index.
   */
  async listUsers(query: { page: number; email?: string }): Promise<UsersPage> {
    const where = query.email
      ? { emailHash: UserEncryptionAdapter.emailHashForSearch(query.email) }
      : {};
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * USERS_PAGE_SIZE,
        take: USERS_PAGE_SIZE,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      users: rows.map((row) => UserAdapter.fromPrisma(row)),
      total,
      page: query.page,
      pageSize: USERS_PAGE_SIZE,
    };
  }

  /** Tous les administrateurs, avec `invitationPending` tant que le compte n'est pas activé. */
  async findAdmins(): Promise<(User & { invitationPending: boolean })[]> {
    const admins = await this.prisma.user.findMany({
      where: { role: Role.ADMIN },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return admins.map((row) => ({
      ...UserAdapter.fromPrisma(row),
      invitationPending: row.emailVerifiedAt === null,
    }));
  }

  async findUserInfosByUserId(userId: string): Promise<UserInfos | null> {
    const userInfos = await this.prisma.userInfos.findUnique({
      where: { userId },
    });
    return userInfos ? UserInfosAdapter.toDomain(userInfos) : null;
  }

  // ============================================
  // Écriture
  // ============================================

  /**
   * Supprime un compte. Les events outbox PENDING de ce compte partent dans la
   * même transaction (sinon le worker enverrait un mail à un compte supprimé) ;
   * les autres relations cascadent (`onDelete: Cascade`).
   *
   * Le dernier administrateur et le dernier super administrateur ne se
   * suppriment pas. Le comptage et la suppression sont dans une transaction
   * SERIALIZABLE : deux suppressions simultanées verraient sinon chacune
   * « il en reste un autre ».
   */
  async deleteUser(id: string): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const target = await tx.user.findUnique({
          where: { id },
          select: { role: true, emailVerifiedAt: true, isSuperAdmin: true },
        });
        if (!target) throw new UserNotFoundException(id);
        if (target.role === Role.ADMIN && target.emailVerifiedAt) {
          await this.assertNotLastAdmin(id, target, tx);
        }
        await this.outbox.deletePendingByUserId(id, tx);
        await tx.user.delete({ where: { id } });
      },
      { isolationLevel: 'Serializable' },
    );
  }

  /**
   * Seuls les admins activés comptent : une invitation jamais honorée ne permet
   * pas d'administrer.
   */
  private async assertNotLastAdmin(
    id: string,
    target: { isSuperAdmin: boolean },
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (await this.isOnlyActiveAdmin(id, {}, tx)) {
      throw new LastAdminException();
    }
    if (!target.isSuperAdmin) return;
    if (await this.isOnlyActiveAdmin(id, { isSuperAdmin: true }, tx)) {
      throw new LastSuperAdminException();
    }
  }

  private async isOnlyActiveAdmin(
    id: string,
    filter: { isSuperAdmin?: true },
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const others = await tx.user.count({
      where: {
        role: Role.ADMIN,
        emailVerifiedAt: { not: null },
        id: { not: id },
        ...filter,
      },
    });
    return others === 0;
  }

  async updateRgpdConsent(userId: string, rgpdConsent: boolean): Promise<void> {
    const exists = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!exists) throw new UserNotFoundException(userId);

    await this.prisma.userInfos.update({
      where: { userId },
      data: { rgpdConsent },
    });
  }

  /**
   * Incrémente la version des tokens — invalide tous les access tokens existants.
   * Appelé au logout pour invalider immédiatement les sessions actives.
   */
  async incrementTokenVersion(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
  }

  // ============================================
  // Méthodes internes (utilisées via UsersModule export par admin/auth)
  // ============================================

  /**
   * Création des `UserInfos` d'un user à l'intérieur d'une transaction Prisma,
   * sur le modèle de `createUserTx` : l'appelant fournit sa propre transaction (ex.
   * le signup, qui y ajoute aussi le code de vérification et le mail).
   *
   * Seul chemin d'écriture de cette table : la date de naissance complète est
   * chiffrée et le mois (1er du mois, en clair) en est dérivé par `UserInfosAdapter`.
   * `userId` est la clé primaire : un second appel pour le même user échoue en base.
   */
  async createUserInfosTx(
    tx: Prisma.TransactionClient,
    userInfos: UserInfos,
  ): Promise<UserInfos> {
    const created = await tx.userInfos.create({
      data: UserInfosAdapter.toPrismaCreate(userInfos),
    });
    return UserInfosAdapter.toDomain(created);
  }

  /**
   * Création de user à l'intérieur d'une transaction Prisma.
   * Exposée pour permettre aux autres features (ex: admin createAdmin) de
   * créer un user dans leur propre transaction.
   */
  async createUserTx(
    tx: Prisma.TransactionClient,
    user: Omit<
      User,
      | 'id'
      | 'tokenVersion'
      | 'twoFactorEnabled'
      | 'twoFactorMethod'
      | 'isSuperAdmin'
    >,
    password: string,
  ): Promise<User> {
    const userForEncryption = {
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
    };
    const encryptedData = UserEncryptionAdapter.toEncrypted(userForEncryption);

    const existingUser = await tx.user.findUnique({
      where: { emailHash: encryptedData.emailHash },
    });
    if (existingUser) throw new DuplicateEmailException();

    // Deux créations simultanées passent toutes deux la lecture ci-dessus :
    // l'index unique de `emailHash` tranche (P2002), même exception.
    const savedUser = await tx.user
      .create({
        data: {
          firstName: encryptedData.firstName,
          lastName: encryptedData.lastName,
          email: encryptedData.email,
          emailHash: encryptedData.emailHash,
          password,
          role: user.role,
        },
      })
      .catch((error: unknown) => {
        if ((error as { code?: unknown } | null)?.code === 'P2002') {
          throw new DuplicateEmailException();
        }
        throw error;
      });

    return UserAdapter.fromPrisma(savedUser);
  }
}
