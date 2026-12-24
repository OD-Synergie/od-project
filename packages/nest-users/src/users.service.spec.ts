import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OutboxService } from '@od-project/nest-outbox';
import type { PrismaClient } from '@od-project/db-schema';
import { UsersService } from './users.service';
import { UserEncryptionAdapter } from './adapters/user-encryption.adapter';
import { Role, Gender } from './entities/user';
import { UserNotFoundException } from './exceptions/user-not-found.exception';
import { DuplicateEmailException } from './exceptions/duplicate-email.exception';
import { LastAdminException } from './exceptions/last-admin.exception';
import { LastSuperAdminException } from './exceptions/last-super-admin.exception';

describe('UsersService', () => {
  let service: UsersService;
  let prisma: PrismaClient;
  let outbox: OutboxService;

  const mockPrismaUser = {
    id: 'user-1',
    firstName: 'John',
    lastName: 'Doe',
    email: 'john@example.com',
    emailHash: 'hash-john',
    password: 'hashed-password',
    role: 'USER' as const,
    isBlocked: false,
    tokenVersion: 0,
    twoFactorEnabled: false,
    twoFactorMethod: 'EMAIL' as const,
    isSuperAdmin: false,
    emailVerifiedAt: null as Date | null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
        update: vi.fn(),
      },
      userInfos: {
        findUnique: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
    } as unknown as PrismaClient;

    outbox = {
      enqueue: vi.fn(),
      deletePendingByUserId: vi.fn().mockResolvedValue(0),
    } as unknown as OutboxService;

    service = new UsersService(prisma, outbox);
  });

  // ============================================
  // createUserTx
  // ============================================
  describe('createUserTx', () => {
    const input = {
      firstName: 'John',
      lastName: 'Doe',
      email: 'john@example.com',
      role: Role.USER,
      isBlocked: false,
    };

    beforeEach(() => {
      vi.spyOn(UserEncryptionAdapter, 'toEncrypted').mockReturnValue({
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
        emailHash: 'hash-john',
      });
    });

    it('creates the user when the email is free', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.user.create).mockResolvedValue(mockPrismaUser as never);

      const user = await service.createUserTx(prisma as never, input, 'hashed');

      expect(user.id).toBe('user-1');
      expect(UserEncryptionAdapter.toEncrypted).toHaveBeenCalledWith({
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
      });
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { emailHash: 'hash-john' },
      });
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          emailHash: 'hash-john',
          password: 'hashed',
          role: Role.USER,
        }),
      });
    });

    it('refuses an email already taken, without its value in the message', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(
        mockPrismaUser as never,
      );

      const error = await service
        .createUserTx(prisma as never, input, 'hashed')
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(DuplicateEmailException);
      expect(
        JSON.stringify((error as DuplicateEmailException).getResponse()),
      ).not.toContain('hash-john');
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('turns the unique index violation of a concurrent creation into the same exception', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.user.create).mockRejectedValue(
        Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
      );

      await expect(
        service.createUserTx(prisma as never, input, 'hashed'),
      ).rejects.toBeInstanceOf(DuplicateEmailException);
    });

    it('lets any other database error through', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      const failure = Object.assign(new Error('timeout'), { code: 'P1008' });
      vi.mocked(prisma.user.create).mockRejectedValue(failure);

      await expect(
        service.createUserTx(prisma as never, input, 'hashed'),
      ).rejects.toBe(failure);
    });

    it('lets an error without any code through', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.user.create).mockRejectedValue(null);

      await expect(
        service.createUserTx(prisma as never, input, 'hashed'),
      ).rejects.toBeNull();
    });
  });

  // ============================================
  // findUserById
  // ============================================
  describe('findUserById', () => {
    it('returns user when found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockPrismaUser);
      const result = await service.findUserById('user-1');
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
      });
      expect(result).toMatchObject({
        id: 'user-1',
        email: 'john@example.com',
        role: Role.USER,
      });
    });

    it('returns null when user not found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      const result = await service.findUserById('nope');
      expect(result).toBeNull();
    });
  });

  // ============================================
  // findUserByEmail
  // ============================================
  describe('findUserByEmail', () => {
    it('returns user when found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockPrismaUser);
      const result = await service.findUserByEmail('john@example.com');
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: {
          emailHash:
            UserEncryptionAdapter.emailHashForSearch('john@example.com'),
        },
      });
      expect(result?.email).toBe('john@example.com');
    });

    it('returns null when user not found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      const result = await service.findUserByEmail('nope@example.com');
      expect(result).toBeNull();
    });
  });

  // ============================================
  // findUserByEmailWithPassword
  // ============================================
  describe('findUserByEmailWithPassword', () => {
    it('returns user with password', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockPrismaUser);
      const result =
        await service.findUserByEmailWithPassword('john@example.com');
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: {
          emailHash:
            UserEncryptionAdapter.emailHashForSearch('john@example.com'),
        },
      });
      expect(result?.password).toBe('hashed-password');
      expect(result?.email).toBe('john@example.com');
    });

    it('returns null when user not found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      const result =
        await service.findUserByEmailWithPassword('nope@example.com');
      expect(result).toBeNull();
    });
  });

  // ============================================
  // listUsers / findAdmins
  // ============================================
  describe('listUsers', () => {
    it('returns the requested page, newest first, with the total', async () => {
      vi.mocked(prisma.user.findMany).mockResolvedValue([
        mockPrismaUser,
      ] as never);
      vi.mocked(prisma.user.count).mockResolvedValue(120);

      const result = await service.listUsers({ page: 3 });

      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {},
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 100,
        take: 50,
      });
      expect(prisma.user.count).toHaveBeenCalledWith({ where: {} });
      expect(result).toMatchObject({ total: 120, page: 3, pageSize: 50 });
      expect(result.users.map((u) => u.id)).toEqual(['user-1']);
      expect(result.users[0]).not.toHaveProperty('password');
    });

    it('searches an exact email through its blind index', async () => {
      vi.spyOn(UserEncryptionAdapter, 'emailHashForSearch').mockReturnValue(
        'hash-john',
      );
      vi.mocked(prisma.user.findMany).mockResolvedValue([]);
      vi.mocked(prisma.user.count).mockResolvedValue(0);

      await service.listUsers({ page: 1, email: 'john@example.com' });

      const where = { emailHash: 'hash-john' };
      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where, skip: 0 }),
      );
      expect(prisma.user.count).toHaveBeenCalledWith({ where });
    });
  });

  describe('findAdmins', () => {
    it('reads only the admins and flags the pending invitations', async () => {
      const admin = { ...mockPrismaUser, role: 'ADMIN' as const };
      vi.mocked(prisma.user.findMany).mockResolvedValue([
        { ...admin, id: 'active', emailVerifiedAt: new Date() },
        { ...admin, id: 'pending', emailVerifiedAt: null },
      ] as never);

      const admins = await service.findAdmins();

      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { role: 'ADMIN' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(admins.map((a) => [a.id, a.invitationPending])).toEqual([
        ['active', false],
        ['pending', true],
      ]);
    });
  });

  // ============================================
  // findUserInfosByUserId
  // ============================================
  describe('findUserInfosByUserId', () => {
    it('returns userInfos when found', async () => {
      vi.mocked(prisma.userInfos.findUnique).mockResolvedValue({
        userId: 'user-1',
        gender: 'MALE',
        birthdate: '1990-05-17',
        birthMonth: new Date(Date.UTC(1990, 4, 1)),
        rgpdConsent: false,
      });
      const result = await service.findUserInfosByUserId('user-1');
      expect(prisma.userInfos.findUnique).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(result?.gender).toBe(Gender.MALE);
      expect(result?.birthdate).toBe('1990-05-17');
    });

    it('returns null when not found', async () => {
      vi.mocked(prisma.userInfos.findUnique).mockResolvedValue(null);
      const result = await service.findUserInfosByUserId('user-1');
      expect(result).toBeNull();
    });
  });

  // ============================================
  // createUserInfosTx
  // ============================================
  describe('createUserInfosTx', () => {
    const input = {
      userId: 'user-2',
      gender: Gender.FEMALE,
      birthdate: '1995-06-15',
      rgpdConsent: false,
    };
    const created = { ...input, birthMonth: new Date(Date.UTC(1995, 5, 1)) };

    it('writes through the adapter in the caller transaction (full date + 1st-of-month)', async () => {
      const tx = { userInfos: { create: vi.fn().mockResolvedValue(created) } };

      const result = await service.createUserInfosTx(tx as never, input);

      // ENABLE_DATA_ENCRYPTION non défini en test → date en clair ; mois TOUJOURS le 1er.
      expect(tx.userInfos.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-2',
          gender: Gender.FEMALE,
          rgpdConsent: false,
          birthdate: '1995-06-15',
          birthMonth: new Date(Date.UTC(1995, 5, 1)),
        },
      });
      expect(result).toEqual(input);
    });

    it('does not open its own transaction (the caller owns it)', async () => {
      const tx = { userInfos: { create: vi.fn().mockResolvedValue(created) } };

      await service.createUserInfosTx(tx as never, input);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('propagates a database failure so the caller transaction rolls back', async () => {
      const dbError = new Error('insert failed');
      const tx = { userInfos: { create: vi.fn().mockRejectedValue(dbError) } };

      await expect(service.createUserInfosTx(tx as never, input)).rejects.toBe(
        dbError,
      );
    });
  });

  // ============================================
  // deleteUser
  // ============================================
  describe('deleteUser', () => {
    it('deletes user when found and purges PENDING outbox events', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        role: 'USER',
        emailVerifiedAt: new Date(),
      } as never);
      await service.deleteUser('user-1');
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { role: true, emailVerifiedAt: true, isSuperAdmin: true },
      });
      expect(prisma.user.count).not.toHaveBeenCalled();
      expect(outbox.deletePendingByUserId).toHaveBeenCalledWith(
        'user-1',
        prisma,
      );
      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'user-1' },
      });
    });

    it('throws UserNotFoundException when user not found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      await expect(service.deleteUser('nope')).rejects.toThrow(
        UserNotFoundException,
      );
      expect(outbox.deletePendingByUserId).not.toHaveBeenCalled();
    });

    it('refuses to delete the last remaining admin', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'admin-1',
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
      } as never);
      vi.mocked(prisma.user.count).mockResolvedValue(0);

      await expect(service.deleteUser('admin-1')).rejects.toThrow(
        LastAdminException,
      );
      expect(prisma.user.count).toHaveBeenCalledWith({
        where: {
          role: 'ADMIN',
          emailVerifiedAt: { not: null },
          id: { not: 'admin-1' },
        },
      });
      expect(outbox.deletePendingByUserId).not.toHaveBeenCalled();
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('deletes an admin when another admin remains', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'admin-1',
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
      } as never);
      vi.mocked(prisma.user.count).mockResolvedValue(1);

      await service.deleteUser('admin-1');

      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'admin-1' },
      });
    });

    it('refuses to delete the last super admin, even when other admins remain', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
        isSuperAdmin: true,
      } as never);
      vi.mocked(prisma.user.count)
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(0);

      await expect(service.deleteUser('super-1')).rejects.toThrow(
        LastSuperAdminException,
      );
      expect(prisma.user.count).toHaveBeenLastCalledWith({
        where: {
          role: 'ADMIN',
          emailVerifiedAt: { not: null },
          id: { not: 'super-1' },
          isSuperAdmin: true,
        },
      });
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('deletes a plain admin without looking for another super admin', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
        isSuperAdmin: false,
      } as never);
      vi.mocked(prisma.user.count)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0);

      await service.deleteUser('admin-1');

      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'admin-1' },
      });
    });

    it('deletes a super admin when another one remains', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        role: 'ADMIN',
        emailVerifiedAt: new Date(),
        isSuperAdmin: true,
      } as never);
      vi.mocked(prisma.user.count).mockResolvedValue(1);

      await service.deleteUser('super-1');

      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'super-1' },
      });
    });

    it('deletes a pending admin without counting the activated ones', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'admin-2',
        role: 'ADMIN',
        emailVerifiedAt: null,
      } as never);
      vi.mocked(prisma.user.count).mockClear();

      await service.deleteUser('admin-2');

      expect(prisma.user.count).not.toHaveBeenCalled();
      expect(prisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'admin-2' },
      });
    });

    it('runs the admin count and the delete in a SERIALIZABLE transaction', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        role: 'USER',
      } as never);

      await service.deleteUser('user-1');

      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'Serializable',
      });
    });
  });

  describe('findPasswordHashById', () => {
    it('returns the stored hash', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        password: 'argon-hash',
      } as never);
      expect(await service.findPasswordHashById('user-1')).toBe('argon-hash');
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { password: true },
      });
    });

    it('returns null when the user does not exist', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      expect(await service.findPasswordHashById('nope')).toBeNull();
    });
  });

  // ============================================
  // updateRgpdConsent
  // ============================================
  describe('updateRgpdConsent', () => {
    it('updates consent when user exists', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
      } as never);
      await service.updateRgpdConsent('user-1', true);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { id: true },
      });
      expect(prisma.userInfos.update).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        data: { rgpdConsent: true },
      });
    });

    it('throws UserNotFoundException when user not found', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      await expect(service.updateRgpdConsent('nope', true)).rejects.toThrow(
        UserNotFoundException,
      );
    });
  });

  // ============================================
  // incrementTokenVersion
  // ============================================
  describe('incrementTokenVersion', () => {
    it('increments tokenVersion atomically', async () => {
      vi.mocked(prisma.user.update).mockResolvedValue({} as never);
      await service.incrementTokenVersion('user-1');
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { tokenVersion: { increment: 1 } },
      });
    });
  });
});
