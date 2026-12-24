import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const VALID_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'.slice(
    0,
    64,
  );

const INDEX_KEY =
  'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

describe('UserEncryptionAdapter', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('ENABLE_DATA_ENCRYPTION=false (pass-through)', () => {
    it('toEncrypted/fromEncrypted leave data untouched (emailHash always computed)', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'false');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      const encrypted = UserEncryptionAdapter.toEncrypted({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
      });
      expect(encrypted).toEqual({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
        emailHash:
          UserEncryptionAdapter.emailHashForSearch('alice@example.com'),
      });
      expect(encrypted.emailHash).toMatch(/^[0-9a-f]{64}$/);

      const decrypted = UserEncryptionAdapter.fromEncrypted({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
      });
      expect(decrypted).toEqual({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
      });
    });
  });

  describe('ENABLE_DATA_ENCRYPTION=true', () => {
    it('encrypts firstName/lastName/email (GCM), round-trips via fromEncrypted', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'true');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      const encrypted = UserEncryptionAdapter.toEncrypted({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
      });
      expect(encrypted.firstName).not.toBe('Alice');
      expect(encrypted.lastName).not.toBe('Dupont');
      expect(encrypted.email).not.toBe('alice@example.com');
      expect(encrypted.emailHash).toBe(
        UserEncryptionAdapter.emailHashForSearch('alice@example.com'),
      );

      const decrypted = UserEncryptionAdapter.fromEncrypted(encrypted);
      expect(decrypted).toEqual({
        firstName: 'Alice',
        lastName: 'Dupont',
        email: 'alice@example.com',
      });
    });

    it('emailHashForSearch is stable and case/whitespace-insensitive', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'true');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      const a = UserEncryptionAdapter.emailHashForSearch('alice@example.com');
      const b = UserEncryptionAdapter.emailHashForSearch(
        '  Alice@Example.COM ',
      );
      expect(a).toBe(b);
    });

    it('stores the email non-deterministically (two encryptions differ)', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'true');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');
      const user = {
        firstName: 'A',
        lastName: 'B',
        email: 'alice@example.com',
      };

      expect(UserEncryptionAdapter.toEncrypted(user).email).not.toBe(
        UserEncryptionAdapter.toEncrypted(user).email,
      );
    });
  });

  describe('birthdate (full date encrypted + clear month)', () => {
    it('clear mode: stores the date as is and derives the first-of-month', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'false');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      const stored = UserEncryptionAdapter.toEncryptedBirthdate('1990-05-14');

      expect(stored.birthdate).toBe('1990-05-14');
      expect(stored.birthMonth.toISOString()).toBe('1990-05-01T00:00:00.000Z');
      expect(UserEncryptionAdapter.fromEncryptedBirthdate('1990-05-14')).toBe(
        '1990-05-14',
      );
    });

    it('encrypted mode: the full date is ciphertext, the month stays clear', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'true');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      const stored = UserEncryptionAdapter.toEncryptedBirthdate('1990-05-14');

      expect(stored.birthdate).toMatch(/^v1:/);
      // Le chiffré est de l'hexadécimal (`v1:iv:tag:ct`) : il ne contient jamais le
      // tiret d'une date ISO. (Chercher « 14 » ou « 1990 » serait instable : des
      // octets aléatoires peuvent contenir ces chiffres par hasard.)
      expect(stored.birthdate).not.toContain('1990-05-14');
      expect(stored.birthdate).toMatch(/^v1:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/);
      expect(
        UserEncryptionAdapter.fromEncryptedBirthdate(stored.birthdate),
      ).toBe('1990-05-14');
      // Pour les statistiques SQL : le mois reste lisible, sans le vrai jour.
      expect(stored.birthMonth.toISOString()).toBe('1990-05-01T00:00:00.000Z');
    });

    it('encrypted mode: the same date encrypts differently each time (non-deterministic)', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'true');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      expect(
        UserEncryptionAdapter.toEncryptedBirthdate('1990-05-14').birthdate,
      ).not.toBe(
        UserEncryptionAdapter.toEncryptedBirthdate('1990-05-14').birthdate,
      );
    });

    it('rejects an invalid date', async () => {
      vi.stubEnv('ENCRYPTION_KEY', VALID_KEY);
      vi.stubEnv('BLIND_INDEX_KEY', INDEX_KEY);
      vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'false');
      const { UserEncryptionAdapter } =
        await import('./user-encryption.adapter');

      expect(() => UserEncryptionAdapter.toEncryptedBirthdate('nope')).toThrow(
        /Invalid birthdate/,
      );
    });
  });

  describe('Boot invariant', () => {
    it('throws at module load when ENCRYPTION_KEY is missing (fallback to empty key)', async () => {
      vi.stubEnv('ENCRYPTION_KEY', undefined);
      await expect(import('./user-encryption.adapter')).rejects.toThrow();
    });
  });
});
