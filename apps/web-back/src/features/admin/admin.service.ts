import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PasswordResetService } from '@od-project/nest-password-reset';
import {
  TrustedDeviceService,
  TwoFactorService,
  TotpService,
  TotpNotEnabledException,
} from '@od-project/nest-two-factor';
import { SecurityNotifier, SecurityNoticeKind } from '@od-project/nest-audit';
import { PrismaService } from '@db-prisma/prisma.service';
import {
  PasswordConfirmationService,
  type PasswordService,
} from '@od-project/nest-auth';
import {
  LastSuperAdminException,
  UsersService,
  Role,
  User,
  UserNotFoundException,
} from '@od-project/nest-users';
import {
  CannotActOnSuperAdminException,
  CannotResetOwnTotpException,
  InvitationNotPendingException,
  InvitationQuotaReachedException,
  NotAnAdminException,
  SuperAdminLimitReachedException,
  SuperAdminRequiredException,
} from '@features/admin/admin.exceptions';
import type { Prisma } from '@od-project/db-schema';

const SERIALIZABLE = { isolationLevel: 'Serializable' as const };

/**
 * Service principal de la feature `admin`.
 *
 * Consolide les opérations admin :
 * - listAdmins / createAdmin / resendInvitation / unblockUser / resetTotp /
 *   revokeAdmin / setSuperAdmin
 *
 * Super administrateurs (2 au plus) : seuls à créer, révoquer, débloquer un
 * admin et à réinitialiser son TOTP ; personne n'agit sur un super admin
 * depuis le panel (son statut se gère par commande serveur, `setSuperAdmin`).
 *
 * Consomme :
 * - UsersService (cross-feature) pour la création de user dans createAdmin
 * - PasswordService (port) et PasswordConfirmationService, via AuthModule :
 *   le mot de passe de l'acteur est vérifié avant toute action sensible
 * - PasswordResetService : code d'activation envoyé au nouvel admin
 * - PrismaService direct pour les queries admin-spécifiques (unblock)
 */
@Injectable()
export class AdminService {
  /** Nombre maximal de super administrateurs. */
  static readonly MAX_SUPER_ADMINS = 2;

  constructor(
    private readonly usersService: UsersService,
    @Inject('PasswordService')
    private readonly passwordService: PasswordService,
    private readonly passwordConfirmation: PasswordConfirmationService,
    private readonly prisma: PrismaService,
    private readonly passwordReset: PasswordResetService,
    private readonly trustedDevices: TrustedDeviceService,
    private readonly twoFactor: TwoFactorService,
    private readonly totp: TotpService,
    private readonly notifier: SecurityNotifier,
  ) {}

  // ============================================
  // Listing admins
  // ============================================

  /** Les admins, avec `invitationPending` tant que le compte n'est pas activé. */
  async findAllAdmins(): Promise<(User & { invitationPending: boolean })[]> {
    return this.usersService.findAdmins();
  }

  // ============================================
  // Création d'un admin
  // ============================================

  /**
   * Crée le compte sans mot de passe utilisable (valeur aléatoire jamais
   * communiquée) et envoie le code d'activation, dans la même transaction.
   */
  async createAdmin(
    input: {
      firstName: string;
      lastName: string;
      email: string;
    },
    options: { superAdmin?: boolean } = {},
  ): Promise<User> {
    const passwordHash = await this.passwordService.hash(
      randomBytes(32).toString('hex'),
    );

    return this.prisma.$transaction(async (tx) => {
      const admin = await this.usersService.createUserTx(
        tx,
        {
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          role: Role.ADMIN,
          isBlocked: false,
        },
        passwordHash,
      );
      if (options.superAdmin) await this.grantSuperAdminTx(tx, admin.id);
      await this.passwordReset.sendInvitationCode(
        { userId: admin.id, email: input.email, firstName: input.firstName },
        tx,
      );
      return { ...admin, isSuperAdmin: options.superAdmin === true };
    }, SERIALIZABLE);
  }

  /** Création depuis le panel : mot de passe de l'acteur, puis `createAdmin`. */
  async createAdminBy(
    actorId: string,
    password: string,
    input: { firstName: string; lastName: string; email: string },
  ): Promise<User> {
    await this.passwordConfirmation.assert(actorId, password);
    return this.createAdmin(input);
  }

  async resendInvitation(userId: string): Promise<void> {
    const admin = await this.findPendingAdmin(userId);
    if (admin.isSuperAdmin) throw new CannotActOnSuperAdminException();
    const sent = await this.passwordReset.sendInvitationCode({
      userId,
      email: admin.email,
      firstName: admin.firstName,
    });
    if (!sent) throw new InvitationQuotaReachedException();
  }

  private async findPendingAdmin(userId: string): Promise<User> {
    const target = await this.usersService.findUserById(userId);
    if (!target) throw new UserNotFoundException(userId);

    const pending = await this.prisma.user.count({
      where: { id: userId, role: Role.ADMIN, emailVerifiedAt: null },
    });
    if (pending !== 1) throw new InvitationNotPendingException();
    return target;
  }

  // ============================================
  // Déblocage d'un compte (utilisateur ou admin)
  // ============================================

  /**
   * N'importe quel admin débloque un utilisateur ; seul un super admin
   * débloque un admin, et jamais un super admin (il se débloque lui-même par
   * le code de récupération envoyé par mail).
   */
  async unblockUser(actor: User, userId: string): Promise<void> {
    const target = await this.usersService.findUserById(userId);
    if (!target) throw new UserNotFoundException(userId);
    if (target.role === Role.ADMIN) this.assertMayManageAdmin(actor, target);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { isBlocked: false },
      });
      await tx.loginAttempt.updateMany({
        where: { userId: userId },
        data: { failedAttempts: 0 },
      });
      // Déblocage manuel (compte suspect, accès perdu) : plus aucun appareil
      // n'est dispensé du second facteur.
      await this.trustedDevices.revokeAll(userId, tx);
      await this.twoFactor.onAccountUnblocked(userId, tx);
    });
    await this.notifier.notify(
      target,
      SecurityNoticeKind.ACCOUNT_UNBLOCKED_BY_ADMIN,
    );
  }

  // ============================================
  // Réinitialisation du TOTP d'un autre administrateur
  // ============================================

  /**
   * Retire l'application d'authentification d'un autre administrateur
   * (téléphone perdu), après le mot de passe de l'acteur. Ses sessions et ses
   * appareils de confiance sont révoqués : il se reconnecte par mot de passe
   * et code mail, puis doit activer une nouvelle application. Jamais pour
   * soi-même, jamais sur un super administrateur.
   */
  async resetTotp(
    actorId: string,
    userId: string,
    password: string,
  ): Promise<void> {
    if (actorId === userId) throw new CannotResetOwnTotpException();
    await this.passwordConfirmation.assert(actorId, password);
    const target = await this.findTargetOtherThanSuperAdmin(userId);
    await this.removeTotpAndSessions(target);
  }

  /**
   * Réinitialisation par commande serveur (`pnpm admin:reset-totp`) : seul
   * recours pour un super administrateur, ou quand aucun autre ne peut le
   * faire. Mêmes effets que depuis le panel. Rend le compte (audit).
   */
  async resetTotpFromServer(email: string): Promise<User> {
    const target = await this.usersService.findUserByEmail(email);
    if (!target) throw new UserNotFoundException(email);
    if (target.role !== Role.ADMIN) throw new NotAnAdminException();
    await this.removeTotpAndSessions(target);
    return target;
  }

  /**
   * Retire l'application, les appareils de confiance et toutes les sessions
   * (`tokenVersion` incrémenté : les access tokens meurent ; refresh tokens
   * révoqués), dans une transaction, puis prévient le titulaire.
   */
  private async removeTotpAndSessions(target: User): Promise<void> {
    const userId = target.id;
    const removed = await this.prisma.$transaction(async (tx) => {
      const done = await this.totp.remove(userId, tx);
      if (!done) return false;
      await this.trustedDevices.revokeAll(userId, tx);
      await tx.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return true;
    });
    if (!removed) throw new TotpNotEnabledException();
    await this.notifier.notify(target, SecurityNoticeKind.TOTP_RESET);
  }

  // ============================================
  // Révocation d'un administrateur
  // ============================================

  /**
   * Supprime le compte d'un administrateur (sessions, appareils de confiance
   * et données liées partent en cascade ; le journal d'audit reste). On le
   * réinvite pour lui rendre un accès. Mot de passe de l'acteur exigé ; jamais
   * un super administrateur ; le titulaire est prévenu par mail.
   */
  async revokeAdmin(
    actorId: string,
    userId: string,
    password: string,
  ): Promise<void> {
    await this.passwordConfirmation.assert(actorId, password);
    const target = await this.findTargetOtherThanSuperAdmin(userId);
    if (target.role !== Role.ADMIN) throw new NotAnAdminException();
    await this.usersService.deleteUser(userId);
    // Après la suppression : elle efface les événements en attente du compte.
    await this.notifier.notify(target, SecurityNoticeKind.ADMIN_REVOKED);
  }

  /** Compte visé par une action du panel : existant, jamais un super admin. */
  private async findTargetOtherThanSuperAdmin(userId: string): Promise<User> {
    const target = await this.usersService.findUserById(userId);
    if (!target) throw new UserNotFoundException(userId);
    if (target.isSuperAdmin) throw new CannotActOnSuperAdminException();
    return target;
  }

  // ============================================
  // Statut de super administrateur (commande serveur seulement)
  // ============================================

  /**
   * Donne ou retire le statut de super administrateur à un admin existant.
   * Plafond de `MAX_SUPER_ADMINS`, jamais moins d'un : le comptage et
   * l'écriture sont dans une transaction SERIALIZABLE (deux commandes
   * simultanées ne dépassent pas le plafond). Rend le compte et `changed`
   * (faux s'il était déjà dans l'état demandé : rien n'est écrit).
   */
  async setSuperAdmin(
    email: string,
    enabled: boolean,
  ): Promise<{ user: User; changed: boolean }> {
    const user = await this.usersService.findUserByEmail(email);
    if (!user) throw new UserNotFoundException(email);
    if (user.role !== Role.ADMIN) throw new NotAnAdminException();
    if (user.isSuperAdmin === enabled) return { user, changed: false };

    await this.prisma.$transaction(
      (tx) =>
        enabled
          ? this.grantSuperAdminTx(tx, user.id)
          : this.revokeSuperAdminTx(tx, user.id),
      SERIALIZABLE,
    );
    return { user: { ...user, isSuperAdmin: enabled }, changed: true };
  }

  private async grantSuperAdminTx(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    const others = await tx.user.count({
      where: { isSuperAdmin: true, id: { not: userId } },
    });
    if (others >= AdminService.MAX_SUPER_ADMINS) {
      throw new SuperAdminLimitReachedException(AdminService.MAX_SUPER_ADMINS);
    }
    await tx.user.update({
      where: { id: userId },
      data: { isSuperAdmin: true },
    });
  }

  private async revokeSuperAdminTx(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    const others = await tx.user.count({
      where: { isSuperAdmin: true, id: { not: userId } },
    });
    if (others === 0) throw new LastSuperAdminException();
    await tx.user.update({
      where: { id: userId },
      data: { isSuperAdmin: false },
    });
  }

  /** Gérer un admin : réservé au super admin, jamais sur un super admin. */
  private assertMayManageAdmin(actor: User, target: User): void {
    if (!actor.isSuperAdmin) throw new SuperAdminRequiredException();
    if (target.isSuperAdmin) throw new CannotActOnSuperAdminException();
  }
}
