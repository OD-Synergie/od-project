import { describe, it, expect, beforeEach } from 'vitest';
import { Argon2PasswordService } from './argon2-password.service';

describe('Argon2PasswordService', () => {
  let service: Argon2PasswordService;

  beforeEach(() => {
    service = new Argon2PasswordService();
  });

  it('hashes a password into an argon2id hash', async () => {
    const hash = await service.hash('Password123!');
    expect(hash).not.toBe('Password123!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('verifies a correct password', async () => {
    const hash = await service.hash('Password123!');
    await expect(service.verify(hash, 'Password123!')).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await service.hash('Password123!');
    await expect(service.verify(hash, 'wrong')).resolves.toBe(false);
  });

  it('returns false instead of throwing on a malformed hash', async () => {
    await expect(service.verify('not-a-hash', 'whatever')).resolves.toBe(false);
  });
});
