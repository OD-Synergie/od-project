import { describe, it, expect } from 'vitest';
import { createEncryption } from '@od-project/encryption';
import { buildAccount } from '../data';
import { createIdentity, hashPassword } from './identity';

const KEY = 'e102a78ac5887d39569c30527165c65fc1db8348cb12ad8958289cd11377ff87';
const INDEX_KEY =
  '7b1f0c8e2a94d3566e0f1a2b3c4d5e6f8091a2b3c4d5e6f708192a3b4c5d6e7f';
const account = buildAccount('user', 1);

const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  ENCRYPTION_KEY: KEY,
  BLIND_INDEX_KEY: INDEX_KEY,
  ...extra,
});

describe('createIdentity — clear mode (ENABLE_DATA_ENCRYPTION != true)', () => {
  const identity = createIdentity(env({ ENABLE_DATA_ENCRYPTION: 'false' }));

  it('stores the TOTP secret in clear text', () => {
    expect(identity.totpSecret('JBSWY3DPEHPK3PXP')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('stores names and email in clear text', () => {
    const fields = identity.userFields(account);
    expect(fields.firstName).toBe(account.firstName);
    expect(fields.lastName).toBe(account.lastName);
    expect(fields.email).toBe(account.email);
  });

  it('still computes a real blind index (the login looks users up by it)', () => {
    const { emailHash } = identity.userFields(account);
    expect(emailHash).toMatch(/^[0-9a-f]{64}$/);
    expect(emailHash).toBe(identity.emailHash(account.email));
  });

  it('computes the same index as the backend encryption factory', () => {
    const backend = createEncryption({
      key: KEY,
      indexKey: INDEX_KEY,
      enabled: true,
    });
    expect(identity.emailHash(account.email)).toBe(
      backend.blindIndex(account.email),
    );
  });
});

describe('createIdentity — encrypted mode (ENABLE_DATA_ENCRYPTION=true)', () => {
  const identity = createIdentity(env({ ENABLE_DATA_ENCRYPTION: 'true' }));
  const backend = createEncryption({
    key: KEY,
    indexKey: INDEX_KEY,
    enabled: true,
  });

  it('encrypts like the backend so the accounts stay readable by the app', () => {
    const fields = identity.userFields(account);
    expect(fields.firstName).toMatch(/^v1:/);
    expect(backend.decrypt(fields.firstName)).toBe(account.firstName);
    expect(backend.decrypt(fields.lastName)).toBe(account.lastName);
    expect(backend.decrypt(fields.email)).toBe(account.email);
  });

  it('encrypts the TOTP secret like the backend', () => {
    const sealed = identity.totpSecret('JBSWY3DPEHPK3PXP');
    expect(sealed).toMatch(/^v1:/);
    expect(backend.decrypt(sealed)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('keeps the same blind index as in clear mode', () => {
    const clear = createIdentity(env({ ENABLE_DATA_ENCRYPTION: 'false' }));
    expect(identity.emailHash(account.email)).toBe(
      clear.emailHash(account.email),
    );
  });
});

describe('createIdentity — birthdate', () => {
  const backend = createEncryption({
    key: KEY,
    indexKey: INDEX_KEY,
    enabled: true,
  });

  it('clear mode: full date as is + first-of-month in clear', () => {
    const identity = createIdentity(env({ ENABLE_DATA_ENCRYPTION: 'false' }));
    const fields = identity.birthFields({
      ...account,
      birthdate: '1990-05-14',
    });
    expect(fields.birthdate).toBe('1990-05-14');
    expect(fields.birthMonth.toISOString()).toBe('1990-05-01T00:00:00.000Z');
  });

  it('encrypted mode: full date is ciphertext readable by the backend, month stays clear', () => {
    const identity = createIdentity(env({ ENABLE_DATA_ENCRYPTION: 'true' }));
    const fields = identity.birthFields({
      ...account,
      birthdate: '1990-05-14',
    });
    expect(fields.birthdate).toMatch(/^v1:/);
    expect(backend.decrypt(fields.birthdate)).toBe('1990-05-14');
    expect(fields.birthMonth.toISOString()).toBe('1990-05-01T00:00:00.000Z');
  });

  it('never leaks the real day in the clear column', () => {
    const identity = createIdentity(env({ ENABLE_DATA_ENCRYPTION: 'true' }));
    for (const day of ['02', '17', '28']) {
      const { birthMonth } = identity.birthFields({
        ...account,
        birthdate: `1990-05-${day}`,
      });
      expect(birthMonth.getUTCDate()).toBe(1);
    }
  });
});

describe('createIdentity — missing keys', () => {
  it('fails clearly when BLIND_INDEX_KEY is absent', () => {
    const identity = createIdentity({ ENCRYPTION_KEY: KEY });
    expect(() => identity.emailHash(account.email)).toThrow(/BLIND_INDEX_KEY/);
  });
});

describe('hashPassword', () => {
  it('produces an Argon2id hash, different each time (random salt)', async () => {
    const a = await hashPassword('Admin-Password1!');
    const b = await hashPassword('Admin-Password1!');
    expect(a).toMatch(/^\$argon2id\$/);
    expect(a).not.toBe(b);
  });
});
