import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsersService } from '@od-project/nest-users';
import type { PasswordService } from '../ports/password-service.port';
import { PasswordConfirmationService } from './password-confirmation.service';

describe('PasswordConfirmationService', () => {
  const users = { findPasswordHashById: vi.fn() };
  const passwords = { hash: vi.fn(), verify: vi.fn() };
  const service = new PasswordConfirmationService(
    users as unknown as UsersService,
    passwords as PasswordService,
  );

  beforeEach(() => {
    users.findPasswordHashById.mockReset().mockResolvedValue('stored-hash');
    passwords.verify.mockReset().mockResolvedValue(true);
  });

  it("accepts the actor's password", async () => {
    await expect(service.assert('u1', 'secret')).resolves.toBeUndefined();
    expect(users.findPasswordHashById).toHaveBeenCalledWith('u1');
    expect(passwords.verify).toHaveBeenCalledWith('stored-hash', 'secret');
  });

  it.each([
    ['a wrong password', () => passwords.verify.mockResolvedValue(false), 'x'],
    ['a missing password', () => undefined, undefined],
    [
      'a missing account',
      () => users.findPasswordHashById.mockResolvedValue(null),
      'secret',
    ],
  ])(
    'refuses %s with INVALID_PASSWORD (400)',
    async (_l, arrange, password) => {
      arrange();
      await expect(service.assert('u1', password)).rejects.toMatchObject({
        errorCode: 'INVALID_PASSWORD',
        status: 400,
      });
    },
  );
});
