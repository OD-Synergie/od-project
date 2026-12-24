import { describe, it, expect, vi } from 'vitest';
import { UserAdapter } from './user.adapter';
import { UserEncryptionAdapter } from './user-encryption.adapter';
import { Role } from '../entities/user';
import type { User as PrismaUser } from '@od-project/db-schema';

const basePrismaUser = {
  id: 'user-1',
  firstName: 'Alice',
  lastName: 'Dupont',
  email: 'alice@example.com',
  isBlocked: false,
  tokenVersion: 2,
  twoFactorEnabled: true,
  twoFactorMethod: 'TOTP',
  isSuperAdmin: false,
} as unknown as PrismaUser;

describe('UserAdapter', () => {
  describe('toDomain', () => {
    it('maps a USER prisma row to the domain User', () => {
      const user = UserAdapter.toDomain({
        ...basePrismaUser,
        role: 'USER',
      } as PrismaUser);
      expect(user).toEqual({
        id: 'user-1',
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
        role: Role.USER,
        isBlocked: false,
        tokenVersion: 2,
        twoFactorEnabled: true,
        twoFactorMethod: 'TOTP',
        isSuperAdmin: false,
      });
    });

    it('maps an ADMIN prisma row to Role.ADMIN', () => {
      const user = UserAdapter.toDomain({
        ...basePrismaUser,
        role: 'ADMIN',
      } as PrismaUser);
      expect(user.role).toBe(Role.ADMIN);
    });
  });

  describe('fromPrisma', () => {
    // ENABLE_DATA_ENCRYPTION=false (défaut vitest.config.mts) -> passthrough
    it('maps without altering data when encryption is disabled', () => {
      const user = UserAdapter.fromPrisma({
        ...basePrismaUser,
        role: 'USER',
      } as PrismaUser);
      expect(user.email).toBe('alice@example.com');
      expect(user.firstName).toBe('Alice');
    });

    it('decrypts the name and the email before mapping', () => {
      const decrypt = vi
        .spyOn(UserEncryptionAdapter, 'fromEncrypted')
        .mockReturnValue({
          firstName: 'Clear first',
          lastName: 'Clear last',
          email: 'clear@example.com',
        });

      const user = UserAdapter.fromPrisma({
        ...basePrismaUser,
        role: 'USER',
      } as PrismaUser);

      expect(decrypt).toHaveBeenCalledWith({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
      });
      expect(user).toMatchObject({
        firstName: 'Clear first',
        lastName: 'Clear last',
        email: 'clear@example.com',
      });
      decrypt.mockRestore();
    });
  });

  describe('toPublic', () => {
    it('strips isBlocked, tokenVersion and the two-factor settings', () => {
      const publicView = UserAdapter.toPublic({
        id: 'user-1',
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
        role: Role.USER,
        isBlocked: true,
        tokenVersion: 5,
        twoFactorEnabled: true,
        twoFactorMethod: 'TOTP',
        isSuperAdmin: false,
      });
      expect(publicView).toEqual({
        id: 'user-1',
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
        role: Role.USER,
      });
      expect(publicView).not.toHaveProperty('isBlocked');
      expect(publicView).not.toHaveProperty('tokenVersion');
      expect(publicView).not.toHaveProperty('twoFactorEnabled');
      expect(publicView).not.toHaveProperty('twoFactorMethod');
      expect(publicView).not.toHaveProperty('isSuperAdmin');
    });
  });
});
