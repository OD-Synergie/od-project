import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminService } from './admin.service';
import {
  LastSuperAdminException,
  UsersService,
  Role,
  UserNotFoundException,
} from '@od-project/nest-users';
import {
  InvalidCurrentPasswordException,
  PasswordConfirmationService,
  type PasswordService,
} from '@od-project/nest-auth';
import { PrismaService } from '@db-prisma/prisma.service';
import { PasswordResetService } from '@od-project/nest-password-reset';
import {
  TrustedDeviceService,
  TwoFactorService,
  TotpService,
  TotpNotEnabledException,
} from '@od-project/nest-two-factor';
import {
  CannotActOnSuperAdminException,
  CannotResetOwnTotpException,
  NotAnAdminException,
  SuperAdminLimitReachedException,
  SuperAdminRequiredException,
} from './admin.exceptions';
import type { SecurityNotifier } from '@od-project/nest-audit';

describe('AdminService', () => {
  let service: AdminService;
  let usersService: UsersService;
  let passwordService: PasswordService;
  let prisma: PrismaService;
  let passwordReset: PasswordResetService;
  let trustedDevices: TrustedDeviceService;
  let twoFactor: TwoFactorService;
  let totp: TotpService;
  let notifier: SecurityNotifier;
  let pendingCount: number;
  let superAdminCount: number;
  let txClient: {
    user: { update: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
    loginAttempt: { updateMany: ReturnType<typeof vi.fn> };
  };

  const mockAdmin = {
    id: 'admin-1',
    firstName: 'Alice',
    lastName: 'Admin',
    email: 'alice@example.com',
    role: Role.ADMIN,
    isBlocked: false,
    tokenVersion: 0,
    twoFactorEnabled: false,
    twoFactorMethod: 'EMAIL' as const,
    isSuperAdmin: false,
  };

  const superAdmin = { ...mockAdmin, id: 'super-1', isSuperAdmin: true };

  const mockUser = {
    id: 'user-1',
    firstName: 'Bob',
    lastName: 'User',
    email: 'bob@example.com',
    role: Role.USER,
    isBlocked: false,
    tokenVersion: 0,
    twoFactorEnabled: false,
    twoFactorMethod: 'EMAIL' as const,
    isSuperAdmin: false,
  };

  beforeEach(() => {
    usersService = {
      findAdmins: vi.fn(),
      findUserById: vi.fn(),
      findUserByEmail: vi.fn(),
      findPasswordHashById: vi.fn().mockResolvedValue('actor-hash'),
      createUserTx: vi.fn(),
      deleteUser: vi.fn().mockResolvedValue(undefined),
    } as unknown as UsersService;

    passwordService = {
      hash: vi.fn().mockResolvedValue('hashed'),
      verify: vi.fn().mockResolvedValue(true),
    } as unknown as PasswordService;

    prisma = {
      user: {
        update: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn(async () => pendingCount),
      },
      loginAttempt: { updateMany: vi.fn() },
      $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(txClient)),
    } as unknown as PrismaService;

    superAdminCount = 0;
    txClient = {
      user: { update: vi.fn(), count: vi.fn(async () => superAdminCount) },
      loginAttempt: { updateMany: vi.fn() },
    };
    pendingCount = 1;
    passwordReset = {
      sendInvitationCode: vi.fn().mockResolvedValue(true),
    } as unknown as PasswordResetService;
    trustedDevices = {
      revokeAll: vi.fn().mockResolvedValue(undefined),
    } as unknown as TrustedDeviceService;
    twoFactor = {
      onAccountUnblocked: vi.fn().mockResolvedValue(undefined),
    } as unknown as TwoFactorService;
    totp = {
      remove: vi.fn().mockResolvedValue(true),
    } as unknown as TotpService;
    notifier = {
      notify: vi.fn().mockResolvedValue(undefined),
    } as unknown as SecurityNotifier;

    service = new AdminService(
      usersService,
      passwordService,
      new PasswordConfirmationService(usersService, passwordService),
      prisma,
      passwordReset,
      trustedDevices,
      twoFactor,
      totp,
      notifier,
    );
  });

  // ============================================
  // createAdminBy
  // ============================================
  describe('password of the acting admin', () => {
    it('creates an admin only after the password of the actor', async () => {
      vi.mocked(usersService.createUserTx).mockResolvedValue({
        ...mockAdmin,
        id: 'admin-2',
      });
      const input = {
        firstName: 'New',
        lastName: 'Admin',
        email: 'new@example.com',
      };

      await expect(
        service.createAdminBy('super-1', 'secret', input),
      ).resolves.toMatchObject({ id: 'admin-2' });

      vi.mocked(passwordService.verify).mockResolvedValue(false);
      vi.mocked(usersService.createUserTx).mockClear();
      await expect(
        service.createAdminBy('super-1', 'wrong', input),
      ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
      expect(usersService.createUserTx).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // findAllAdmins
  // ============================================
  describe('findAllAdmins', () => {
    it('returns the admins with the state of their invitation', async () => {
      const admins = [{ ...mockAdmin, invitationPending: true }];
      vi.mocked(usersService.findAdmins).mockResolvedValue(admins as never);

      await expect(service.findAllAdmins()).resolves.toEqual(admins);
    });
  });

  // ============================================
  // createAdmin
  // ============================================
  describe('createAdmin', () => {
    const input = {
      firstName: 'New',
      lastName: 'Admin',
      email: 'new@example.com',
    };

    it('creates the admin with a random password and sends the code in the same transaction', async () => {
      vi.mocked(usersService.createUserTx).mockResolvedValue({
        ...mockAdmin,
        id: 'admin-2',
      });

      const result = await service.createAdmin(input);

      expect(passwordService.hash).toHaveBeenCalledWith(
        expect.stringMatching(/^[0-9a-f]{64}$/),
      );
      const tx = vi.mocked(usersService.createUserTx).mock.calls[0][0];
      expect(usersService.createUserTx).toHaveBeenCalledWith(
        tx,
        {
          firstName: 'New',
          lastName: 'Admin',
          email: 'new@example.com',
          role: Role.ADMIN,
          isBlocked: false,
        },
        'hashed',
      );
      expect(passwordReset.sendInvitationCode).toHaveBeenCalledWith(
        { userId: 'admin-2', email: 'new@example.com', firstName: 'New' },
        tx,
      );
      expect(result.role).toBe(Role.ADMIN);
      expect(result.isSuperAdmin).toBe(false);
      expect(txClient.user.update).not.toHaveBeenCalled();
    });

    it('creates a super admin in a serializable transaction', async () => {
      vi.mocked(usersService.createUserTx).mockResolvedValue({
        ...mockAdmin,
        id: 'admin-2',
      });
      superAdminCount = 1;

      const result = await service.createAdmin(input, { superAdmin: true });

      expect(txClient.user.count).toHaveBeenCalledWith({
        where: { isSuperAdmin: true, id: { not: 'admin-2' } },
      });
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'admin-2' },
        data: { isSuperAdmin: true },
      });
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'Serializable',
      });
      expect(result.isSuperAdmin).toBe(true);
    });

    it('refuses a third super admin and sends no code', async () => {
      vi.mocked(usersService.createUserTx).mockResolvedValue({
        ...mockAdmin,
        id: 'admin-3',
      });
      superAdminCount = 2;

      await expect(
        service.createAdmin(input, { superAdmin: true }),
      ).rejects.toBeInstanceOf(SuperAdminLimitReachedException);
      expect(passwordReset.sendInvitationCode).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // resendInvitation
  // ============================================
  describe('resendInvitation', () => {
    beforeEach(() => {
      vi.mocked(usersService.findUserById).mockResolvedValue(mockAdmin);
    });

    it('sends a new code to a pending admin', async () => {
      await service.resendInvitation('admin-1');

      expect(prisma.user.count).toHaveBeenCalledWith({
        where: { id: 'admin-1', role: Role.ADMIN, emailVerifiedAt: null },
      });
      expect(passwordReset.sendInvitationCode).toHaveBeenCalledWith({
        userId: 'admin-1',
        email: 'alice@example.com',
        firstName: 'Alice',
      });
    });

    it('refuses an account without a pending invitation', async () => {
      pendingCount = 0;

      await expect(service.resendInvitation('admin-1')).rejects.toMatchObject({
        errorCode: 'INVITATION_NOT_PENDING',
      });
      expect(passwordReset.sendInvitationCode).not.toHaveBeenCalled();
    });

    it('reports a reached daily quota', async () => {
      vi.mocked(passwordReset.sendInvitationCode).mockResolvedValue(false);

      await expect(service.resendInvitation('admin-1')).rejects.toMatchObject({
        errorCode: 'INVITATION_QUOTA_REACHED',
      });
    });

    it('throws UserNotFoundException for an unknown id', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(null);

      await expect(service.resendInvitation('nope')).rejects.toThrow(
        UserNotFoundException,
      );
    });

    it('refuses to act on a super admin', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(superAdmin);

      await expect(service.resendInvitation('super-1')).rejects.toBeInstanceOf(
        CannotActOnSuperAdminException,
      );
      expect(passwordReset.sendInvitationCode).not.toHaveBeenCalled();
    });
  });

  // ============================================
  // unblockUser
  // ============================================
  describe('unblockUser', () => {
    it('unblocks an admin (by a super admin) and resets attempts in transaction', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(mockAdmin);
      const txUser = { update: vi.fn() };
      const txLogin = { updateMany: vi.fn() };
      const tx = { user: txUser, loginAttempt: txLogin };
      vi.mocked(prisma.$transaction).mockImplementation(
        async (cb: (tx: PrismaService) => unknown) =>
          cb(tx as unknown as PrismaService),
      );

      await service.unblockUser(superAdmin, 'admin-1');

      expect(txUser.update).toHaveBeenCalledWith({
        where: { id: 'admin-1' },
        data: { isBlocked: false },
      });
      expect(txLogin.updateMany).toHaveBeenCalledWith({
        where: { userId: 'admin-1' },
        data: { failedAttempts: 0 },
      });
      expect(trustedDevices.revokeAll).toHaveBeenCalledWith('admin-1', tx);
      expect(twoFactor.onAccountUnblocked).toHaveBeenCalledWith('admin-1', tx);
      expect(notifier.notify).toHaveBeenCalledWith(
        mockAdmin,
        'ACCOUNT_UNBLOCKED_BY_ADMIN',
      );
    });

    it('lets any admin unblock a user', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(mockUser);

      await service.unblockUser(mockAdmin, 'user-1');

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(twoFactor.onAccountUnblocked).toHaveBeenCalledWith(
        'user-1',
        txClient,
      );
    });

    it('refuses an admin who is not a super admin to unblock an admin', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue({
        ...mockAdmin,
        id: 'admin-2',
      });

      await expect(
        service.unblockUser(mockAdmin, 'admin-2'),
      ).rejects.toBeInstanceOf(SuperAdminRequiredException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses to unblock a super admin, even for another super admin', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue({
        ...superAdmin,
        id: 'super-2',
      });

      await expect(
        service.unblockUser(superAdmin, 'super-2'),
      ).rejects.toBeInstanceOf(CannotActOnSuperAdminException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('throws UserNotFoundException when admin not found', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(null);
      await expect(service.unblockUser(superAdmin, 'nope')).rejects.toThrow(
        UserNotFoundException,
      );
    });
  });

  // ============================================
  // resetTotp
  // ============================================
  describe('resetTotp', () => {
    const target = {
      ...mockAdmin,
      id: 'admin-2',
      twoFactorMethod: 'TOTP' as const,
    };
    let tx: {
      user: { update: ReturnType<typeof vi.fn> };
      refreshToken: { updateMany: ReturnType<typeof vi.fn> };
    };
    beforeEach(() => {
      tx = { user: { update: vi.fn() }, refreshToken: { updateMany: vi.fn() } };
      vi.mocked(prisma.$transaction).mockImplementation(
        async (cb: (tx: PrismaService) => unknown) =>
          cb(tx as unknown as PrismaService),
      );
      vi.mocked(usersService.findUserById).mockResolvedValue(target);
    });

    it("removes another admin's app, closes all their sessions and warns them", async () => {
      await service.resetTotp('admin-1', 'admin-2', 'secret');

      expect(passwordService.verify).toHaveBeenCalledWith(
        'actor-hash',
        'secret',
      );
      expect(totp.remove).toHaveBeenCalledWith('admin-2', tx);
      expect(trustedDevices.revokeAll).toHaveBeenCalledWith('admin-2', tx);
      expect(tx.user.update).toHaveBeenCalledWith({
        where: { id: 'admin-2' },
        data: { tokenVersion: { increment: 1 } },
      });
      expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'admin-2', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(notifier.notify).toHaveBeenCalledWith(target, 'TOTP_RESET');
    });

    it('refuses a wrong password of the actor, before any effect', async () => {
      vi.mocked(passwordService.verify).mockResolvedValue(false);

      await expect(
        service.resetTotp('admin-1', 'admin-2', 'wrong'),
      ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
      expect(totp.remove).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('refuses to reset your own app, before the password and any lookup', async () => {
      await expect(
        service.resetTotp('admin-1', 'admin-1', 'secret'),
      ).rejects.toBeInstanceOf(CannotResetOwnTotpException);
      expect(passwordService.verify).not.toHaveBeenCalled();
      expect(usersService.findUserById).not.toHaveBeenCalled();
      expect(totp.remove).not.toHaveBeenCalled();
    });

    it('throws UserNotFoundException for an unknown account', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(null);

      await expect(
        service.resetTotp('admin-1', 'nope', 'secret'),
      ).rejects.toThrow(UserNotFoundException);
      expect(totp.remove).not.toHaveBeenCalled();
    });

    it('reports TOTP_NOT_ENABLED and changes nothing without a confirmed app', async () => {
      vi.mocked(totp.remove).mockResolvedValue(false);

      await expect(
        service.resetTotp('admin-1', 'admin-2', 'secret'),
      ).rejects.toBeInstanceOf(TotpNotEnabledException);
      expect(trustedDevices.revokeAll).not.toHaveBeenCalled();
      expect(tx.user.update).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('refuses to reset the app of a super admin', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(superAdmin);

      await expect(
        service.resetTotp('admin-1', 'super-1', 'secret'),
      ).rejects.toBeInstanceOf(CannotActOnSuperAdminException);
      expect(totp.remove).not.toHaveBeenCalled();
    });

    describe('from the server', () => {
      it('resets any admin, super admin included, with the same effects', async () => {
        vi.mocked(usersService.findUserByEmail).mockResolvedValue(superAdmin);

        await expect(
          service.resetTotpFromServer('alice@example.com'),
        ).resolves.toBe(superAdmin);
        expect(passwordService.verify).not.toHaveBeenCalled();
        expect(totp.remove).toHaveBeenCalledWith('super-1', tx);
        expect(tx.refreshToken.updateMany).toHaveBeenCalled();
        expect(notifier.notify).toHaveBeenCalledWith(superAdmin, 'TOTP_RESET');
      });

      it('refuses an account that is not an admin, or unknown', async () => {
        vi.mocked(usersService.findUserByEmail).mockResolvedValue(mockUser);
        await expect(
          service.resetTotpFromServer('bob@example.com'),
        ).rejects.toBeInstanceOf(NotAnAdminException);

        vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);
        await expect(
          service.resetTotpFromServer('nope@example.com'),
        ).rejects.toThrow(UserNotFoundException);
        expect(totp.remove).not.toHaveBeenCalled();
      });
    });
  });

  // ============================================
  // revokeAdmin
  // ============================================
  describe('revokeAdmin', () => {
    it('deletes the account of an admin, then warns them', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(mockAdmin);

      await service.revokeAdmin('super-1', 'admin-1', 'secret');

      expect(usersService.deleteUser).toHaveBeenCalledWith('admin-1');
      expect(notifier.notify).toHaveBeenCalledWith(mockAdmin, 'ADMIN_REVOKED');
      // Après la suppression : elle efface les événements en attente du compte.
      expect(
        vi.mocked(usersService.deleteUser).mock.invocationCallOrder[0],
      ).toBeLessThan(vi.mocked(notifier.notify).mock.invocationCallOrder[0]);
    });

    it('refuses a wrong password of the actor, before any lookup', async () => {
      vi.mocked(passwordService.verify).mockResolvedValue(false);

      await expect(
        service.revokeAdmin('super-1', 'admin-1', 'wrong'),
      ).rejects.toBeInstanceOf(InvalidCurrentPasswordException);
      expect(usersService.findUserById).not.toHaveBeenCalled();
      expect(usersService.deleteUser).not.toHaveBeenCalled();
    });

    it('refuses a user who is not an admin', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(mockUser);

      await expect(
        service.revokeAdmin('super-1', 'user-1', 'secret'),
      ).rejects.toBeInstanceOf(NotAnAdminException);
      expect(usersService.deleteUser).not.toHaveBeenCalled();
    });

    it('refuses a super admin', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(superAdmin);

      await expect(
        service.revokeAdmin('super-2', 'super-1', 'secret'),
      ).rejects.toBeInstanceOf(CannotActOnSuperAdminException);
      expect(usersService.deleteUser).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('throws UserNotFoundException for an unknown account', async () => {
      vi.mocked(usersService.findUserById).mockResolvedValue(null);

      await expect(
        service.revokeAdmin('super-1', 'nope', 'secret'),
      ).rejects.toThrow(UserNotFoundException);
    });
  });

  // ============================================
  // setSuperAdmin
  // ============================================
  describe('setSuperAdmin', () => {
    it('grants the status under the limit', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(mockAdmin);
      superAdminCount = 1;

      const { user, changed } = await service.setSuperAdmin(
        'alice@example.com',
        true,
      );

      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'admin-1' },
        data: { isSuperAdmin: true },
      });
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'Serializable',
      });
      expect(user.isSuperAdmin).toBe(true);
      expect(changed).toBe(true);
    });

    it('refuses a third super admin', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(mockAdmin);
      superAdminCount = 2;

      await expect(
        service.setSuperAdmin('alice@example.com', true),
      ).rejects.toMatchObject({ errorCode: 'SUPER_ADMIN_LIMIT_REACHED' });
      expect(txClient.user.update).not.toHaveBeenCalled();
    });

    it('revokes the status when another super admin remains', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(superAdmin);
      superAdminCount = 1;

      const { user, changed } = await service.setSuperAdmin(
        'alice@example.com',
        false,
      );

      expect(txClient.user.count).toHaveBeenCalledWith({
        where: { isSuperAdmin: true, id: { not: 'super-1' } },
      });
      expect(txClient.user.update).toHaveBeenCalledWith({
        where: { id: 'super-1' },
        data: { isSuperAdmin: false },
      });
      expect(user.isSuperAdmin).toBe(false);
      expect(changed).toBe(true);
    });

    it('never removes the last super admin', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(superAdmin);
      superAdminCount = 0;

      await expect(
        service.setSuperAdmin('alice@example.com', false),
      ).rejects.toBeInstanceOf(LastSuperAdminException);
      expect(txClient.user.update).not.toHaveBeenCalled();
    });

    it('writes nothing when the status is already the requested one', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(superAdmin);

      await expect(
        service.setSuperAdmin('alice@example.com', true),
      ).resolves.toEqual({ user: superAdmin, changed: false });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses an account that is not an admin', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(mockUser);

      await expect(
        service.setSuperAdmin('bob@example.com', true),
      ).rejects.toBeInstanceOf(NotAnAdminException);
    });

    it('throws UserNotFoundException for an unknown email', async () => {
      vi.mocked(usersService.findUserByEmail).mockResolvedValue(null);

      await expect(
        service.setSuperAdmin('nope@example.com', true),
      ).rejects.toThrow(UserNotFoundException);
    });
  });
});
