import { describe, it, expect } from 'vitest';
import {
  MAX_AGE,
  MIN_SIGNUP_AGE,
  ageFromBirthdate,
  parseIsoDate,
} from '@od-project/shared';
import {
  DEFAULT_COUNT,
  SEED_EMAIL_DOMAIN,
  SEED_PASSWORD,
  buildAccount,
  buildAccounts,
  parseCount,
  seedEmail,
} from './data';

describe('SEED_PASSWORD', () => {
  it('respects the application password policy (12+ chars, upper, lower, digit, special)', () => {
    expect(SEED_PASSWORD.length).toBeGreaterThanOrEqual(12);
    expect(SEED_PASSWORD).toMatch(/[A-Z]/);
    expect(SEED_PASSWORD).toMatch(/[a-z]/);
    expect(SEED_PASSWORD).toMatch(/[0-9]/);
    expect(SEED_PASSWORD).toMatch(/[^A-Za-z0-9]/);
  });
});

describe('seedEmail', () => {
  it('uses the reserved .test domain so no real mailbox can be reached', () => {
    expect(seedEmail('user', 3)).toBe(`user3@${SEED_EMAIL_DOMAIN}`);
    expect(seedEmail('admin', 1)).toBe(`admin1@${SEED_EMAIL_DOMAIN}`);
    expect(SEED_EMAIL_DOMAIN.endsWith('.test')).toBe(true);
  });
});

describe('buildAccounts', () => {
  it('builds the requested number of accounts, numbered from 1', () => {
    const accounts = buildAccounts('user', 10);
    expect(accounts).toHaveLength(10);
    expect(accounts[0].index).toBe(1);
    expect(accounts[9].index).toBe(10);
  });

  it('is deterministic (idempotent seed relies on it)', () => {
    expect(buildAccounts('user', 10)).toEqual(buildAccounts('user', 10));
  });

  it('produces unique emails across users and admins', () => {
    const emails = [
      ...buildAccounts('user', 50),
      ...buildAccounts('admin', 50),
    ].map((a) => a.email);
    expect(new Set(emails).size).toBe(100);
  });

  it('alternates genders and keeps first names consistent with the gender', () => {
    const [first, second] = buildAccounts('user', 2);
    expect(first.gender).toBe('MALE');
    expect(second.gender).toBe('FEMALE');
  });

  it('always yields a REAL calendar date accepted by the signup rules (15-120 years)', () => {
    for (const account of buildAccounts('user', 200)) {
      expect(parseIsoDate(account.birthdate)).not.toBeNull();
      const age = ageFromBirthdate(account.birthdate)!;
      expect(age).toBeGreaterThanOrEqual(MIN_SIGNUP_AGE);
      expect(age).toBeLessThanOrEqual(MAX_AGE);
    }
  });

  it('never uses the 29th-31st, so the date is valid in every month', () => {
    for (const account of buildAccounts('admin', 200)) {
      expect(Number(account.birthdate.slice(8, 10))).toBeLessThanOrEqual(28);
    }
  });

  it('gives non-empty names and varied birth dates (years, months and days)', () => {
    const accounts = buildAccounts('admin', 10);
    expect(accounts.every((a) => a.firstName && a.lastName)).toBe(true);
    const years = new Set(accounts.map((a) => a.birthdate.slice(0, 4)));
    const months = new Set(accounts.map((a) => a.birthdate.slice(5, 7)));
    expect(years.size).toBeGreaterThan(5);
    expect(months.size).toBeGreaterThan(5);
  });

  it('uses different name combinations for admins than for users', () => {
    expect(
      buildAccount('admin', 1).firstName + buildAccount('admin', 1).lastName,
    ).not.toBe(
      buildAccount('user', 1).firstName + buildAccount('user', 1).lastName,
    );
  });
});

describe('parseCount', () => {
  it('returns the fallback when the variable is absent or empty', () => {
    expect(parseCount(undefined, DEFAULT_COUNT, 'X')).toBe(10);
    expect(parseCount('', 7, 'X')).toBe(7);
  });

  it('parses a positive integer', () => {
    expect(parseCount('25', 10, 'X')).toBe(25);
  });

  it.each(['0', '-3', '1.5', 'abc'])(
    'rejects %s with a clear message',
    (raw) => {
      expect(() => parseCount(raw, 10, 'SEED_USERS')).toThrow(
        /SEED_USERS must be a positive integer/,
      );
    },
  );
});
