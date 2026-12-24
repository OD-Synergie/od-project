import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TotpEnrollmentRequiredException,
  type TwoFactorService,
} from '@od-project/nest-two-factor';
import {
  Role,
  UserNotFoundException,
  type User,
  type UsersService,
} from '@od-project/nest-users';
import {
  AdminAccountProtectedException,
  CannotDeleteOtherAccountException,
  InvalidCurrentPasswordException,
} from '../exceptions/auth.exceptions';
import { AccountDeletionService } from './account-deletion.service';
import type { PasswordConfirmationService } from './password-confirmation.service';

const user: User = {
  id: 'user-1',
  firstName: 'Bob',
  lastName: 'User',
  email: 'bob@example.com',
  role: Role.USER,
  isBlocked: false,
  tokenVersion: 0,
  twoFactorEnabled: false,
  twoFactorMethod: 'EMAIL',
  isSuperAdmin: false,
};
const admin: User = {
  ...user,
  id: 'admin-1',
  role: Role.ADMIN,
  twoFactorMethod: 'TOTP',
};

describe('AccountDeletionService', () => {
  const users = { findUserById: vi.fn(), deleteUser: vi.fn() };
  const confirmation = { assert: vi.fn() };
  const twoFactor = {
    requiresTotpEnrollment: (u: User) =>
      u.role === Role.ADMIN && u.twoFactorMethod !== 'TOTP',
  };
  const service = new AccountDeletionService(
    users as unknown as UsersService,
    confirmation as unknown as PasswordConfirmationService,
    twoFactor as unknown as TwoFactorService,
  );
  const remove = (actor: User, targetId: string) =>
    service.delete({ actor, targetId, password: 'secret' });

  beforeEach(() => {
    vi.resetAllMocks();
    users.findUserById.mockResolvedValue({ ...user, id: 'user-2' });
  });

  it.each([
    ['user', user],
    ['admin', admin],
    [
      'admin without an authenticator app',
      { ...admin, twoFactorMethod: 'EMAIL' as const },
    ],
  ])('lets a %s delete their own account', async (_label, actor) => {
    users.findUserById.mockResolvedValue(actor);

    await remove(actor, actor.id);

    expect(confirmation.assert).toHaveBeenCalledWith(actor.id, 'secret');
    expect(users.deleteUser).toHaveBeenCalledWith(actor.id);
  });

  it("lets an admin delete a user, with the ADMIN's password", async () => {
    await remove(admin, 'user-2');

    expect(confirmation.assert).toHaveBeenCalledWith('admin-1', 'secret');
    expect(users.deleteUser).toHaveBeenCalledWith('user-2');
  });

  it('refuses a user acting on another account, before looking at the password', async () => {
    await expect(remove(user, 'user-2')).rejects.toBeInstanceOf(
      CannotDeleteOtherAccountException,
    );
    expect(confirmation.assert).not.toHaveBeenCalled();
    expect(users.deleteUser).not.toHaveBeenCalled();
  });

  it('refuses an admin who has not enrolled an authenticator app', async () => {
    await expect(
      remove({ ...admin, twoFactorMethod: 'EMAIL' }, 'user-2'),
    ).rejects.toBeInstanceOf(TotpEnrollmentRequiredException);
    expect(users.deleteUser).not.toHaveBeenCalled();
  });

  it.each([admin, { ...admin, isSuperAdmin: true }])(
    'never deletes another admin, even for a super admin',
    async (actor) => {
      users.findUserById.mockResolvedValue({ ...admin, id: 'admin-2' });

      await expect(remove(actor, 'admin-2')).rejects.toBeInstanceOf(
        AdminAccountProtectedException,
      );
      expect(users.deleteUser).not.toHaveBeenCalled();
    },
  );

  it('answers 404 for an unknown target', async () => {
    users.findUserById.mockResolvedValue(null);
    await expect(remove(admin, 'ghost')).rejects.toBeInstanceOf(
      UserNotFoundException,
    );
  });

  it('deletes nothing when the password is wrong', async () => {
    confirmation.assert.mockRejectedValue(
      new InvalidCurrentPasswordException(),
    );
    await expect(remove(user, 'user-1')).rejects.toBeInstanceOf(
      InvalidCurrentPasswordException,
    );
    expect(users.deleteUser).not.toHaveBeenCalled();
  });
});
