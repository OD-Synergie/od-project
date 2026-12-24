import { describe, it, expect } from 'vitest';
import {
  passwordSchema,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  PASSWORD_SPECIAL_CHARS,
} from './password.schema.js';

/**
 * Partition du domaine : un mot de passe valide, puis un échec par règle de la
 * politique (longueur, majuscule, minuscule, chiffre, caractère spécial).
 * Toutes les règles partagent le même message — on asserte donc l'échec, pas le
 * détail du message par règle.
 */
describe('passwordSchema', () => {
  it('accepts a password satisfying the full policy', () => {
    const result = passwordSchema.safeParse('Abcdef1!ghij');
    expect(result.success).toBe(true);
  });

  it('rejects a password shorter than 12 characters', () => {
    // 11 chars mais qui satisfait majuscule/minuscule/chiffre/spécial :
    // seule la longueur doit être en cause.
    const result = passwordSchema.safeParse('Abcde1!ghij');
    expect(result.success).toBe(false);
  });

  it('rejects a password without an uppercase letter', () => {
    const result = passwordSchema.safeParse('abcdef1!ghij');
    expect(result.success).toBe(false);
  });

  it('rejects a password without a lowercase letter', () => {
    const result = passwordSchema.safeParse('ABCDEF1!GHIJ');
    expect(result.success).toBe(false);
  });

  it('rejects a password without a digit', () => {
    const result = passwordSchema.safeParse('Abcdefg!hijk');
    expect(result.success).toBe(false);
  });

  it('rejects a password without a special character', () => {
    const result = passwordSchema.safeParse('Abcdef1ghijk');
    expect(result.success).toBe(false);
  });

  describe('special characters (explicit list)', () => {
    // 11 caractères sûrs (maj, min, chiffre) + 1 caractère testé = 12 → seule la règle
    // « spécial » est en cause.
    const withChar = (c: string) => `Abcdefg1hij${c}`;

    it('lists exactly the 32 ASCII punctuation characters', () => {
      expect([...PASSWORD_SPECIAL_CHARS]).toHaveLength(32);
      expect(new Set(PASSWORD_SPECIAL_CHARS).size).toBe(32);
    });

    it.each([...PASSWORD_SPECIAL_CHARS])(
      'accepts %s as the special character',
      (c) => {
        expect(passwordSchema.safeParse(withChar(c)).success).toBe(true);
      },
    );

    it.each(['é', 'ç', 'ñ', 'ü', '€', '£', '§', '°', 'µ', '😀', ' '])(
      'does not count %j as a special character',
      (c) => {
        expect(passwordSchema.safeParse(withChar(c)).success).toBe(false);
      },
    );

    it('still accepts accents and spaces anywhere, as long as a listed special character is present', () => {
      expect(passwordSchema.safeParse('Bébé chaud 12!ç').success).toBe(true);
    });
  });

  it('exposes the policy message on failure', () => {
    const result = passwordSchema.safeParse('court');
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe(PASSWORD_POLICY_MESSAGE);
    }
  });

  it('accepts a password at exactly the minimum length', () => {
    const atMin = 'Abcdefg1!jkl';
    expect(atMin).toHaveLength(PASSWORD_MIN_LENGTH);
    expect(passwordSchema.safeParse(atMin).success).toBe(true);
  });
});
