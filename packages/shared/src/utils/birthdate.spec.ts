import { describe, it, expect } from 'vitest';
import {
  MIN_SIGNUP_AGE,
  MAX_AGE,
  ageFromBirthdate,
  ageOn,
  birthMonthOf,
  formatBirthdate,
  parseIsoDate,
  todayParts,
} from './birthdate';

describe('constants', () => {
  it('pin the legal and sanity bounds', () => {
    expect(MIN_SIGNUP_AGE).toBe(15);
    expect(MAX_AGE).toBe(120);
  });
});

describe('parseIsoDate', () => {
  it('returns the parts of a valid date', () => {
    expect(parseIsoDate('1990-05-14')).toEqual({
      year: 1990,
      month: 5,
      day: 14,
    });
  });

  it.each([
    '',
    '1990',
    '1990-5-14',
    '90-05-14',
    '1990/05/14',
    '1990-05-14T00:00',
    ' 1990-05-14',
  ])('rejects the format %s', (value) => {
    expect(parseIsoDate(value)).toBeNull();
  });

  it.each([
    '1990-00-10',
    '1990-13-10',
    '1990-05-00',
    '1990-05-32',
    '1990-04-31',
    '1990-02-30',
  ])('rejects the impossible date %s', (value) => {
    expect(parseIsoDate(value)).toBeNull();
  });

  it('rejects years 0000-0099 (Date.UTC would read them as 1900-1999)', () => {
    expect(parseIsoDate('0000-01-01')).toBeNull();
    expect(parseIsoDate('0050-06-15')).toBeNull();
    expect(parseIsoDate('0099-12-31')).toBeNull();
    // Dès l'an 100, le comportement est normal : MAX_AGE rejettera ensuite la date.
    expect(parseIsoDate('0100-01-01')).toEqual({ year: 100, month: 1, day: 1 });
  });

  it('handles leap years: 29 Feb exists in 2000 and 2024 only', () => {
    expect(parseIsoDate('2000-02-29')).not.toBeNull();
    expect(parseIsoDate('2024-02-29')).not.toBeNull();
    expect(parseIsoDate('1900-02-29')).toBeNull(); // 1900 n'est pas bissextile
    expect(parseIsoDate('2023-02-29')).toBeNull();
  });
});

describe('ageOn', () => {
  const birth = { year: 2000, month: 5, day: 14 };

  it('counts completed years only (day before the birthday)', () => {
    expect(ageOn(birth, { year: 2026, month: 5, day: 13 })).toBe(25);
  });

  it('turns the age on the birthday itself', () => {
    expect(ageOn(birth, { year: 2026, month: 5, day: 14 })).toBe(26);
  });

  it('is the same all through the year after the birthday', () => {
    expect(ageOn(birth, { year: 2026, month: 12, day: 31 })).toBe(26);
  });

  it('compares the month before the day', () => {
    // 14 mai passé en avril ? non : avril < mai, même si le jour (30) > 14.
    expect(ageOn(birth, { year: 2026, month: 4, day: 30 })).toBe(25);
    expect(ageOn(birth, { year: 2026, month: 6, day: 1 })).toBe(26);
  });

  it('is negative for a birth in the future', () => {
    expect(
      ageOn({ year: 2030, month: 1, day: 1 }, { year: 2026, month: 1, day: 1 }),
    ).toBeLessThan(0);
  });
});

describe('ageFromBirthdate', () => {
  const now = new Date(Date.UTC(2026, 4, 14)); // 14 mai 2026, 00:00 UTC

  it('returns the exact age at the given instant', () => {
    expect(ageFromBirthdate('2011-05-14', now)).toBe(15);
    expect(ageFromBirthdate('2011-05-15', now)).toBe(14);
  });

  it('returns null for an invalid date', () => {
    expect(ageFromBirthdate('nope', now)).toBeNull();
  });

  it('does not depend on the timezone (no Date parsing of the birthdate)', () => {
    expect(ageFromBirthdate('1990-01-01', new Date(Date.UTC(2026, 0, 1)))).toBe(
      36,
    );
  });
});

describe('todayParts', () => {
  it('returns UTC calendar components (month is 1-based)', () => {
    expect(todayParts(new Date(Date.UTC(2026, 0, 31)))).toEqual({
      year: 2026,
      month: 1,
      day: 31,
    });
    expect(todayParts(new Date(Date.UTC(2026, 11, 1)))).toEqual({
      year: 2026,
      month: 12,
      day: 1,
    });
  });

  it('does not depend on the machine timezone: the same instant gives the same day', () => {
    // 23 h 30 UTC le 31 décembre = 0 h 30 le 1er janvier à Paris : on reste sur la date UTC.
    expect(todayParts(new Date('2026-12-31T23:30:00Z'))).toEqual({
      year: 2026,
      month: 12,
      day: 31,
    });
    expect(todayParts(new Date('2027-01-01T00:30:00+01:00'))).toEqual({
      year: 2026,
      month: 12,
      day: 31,
    });
  });

  it('never makes a minor look older: a 15th birthday is counted from the UTC date', () => {
    // 15 mai 2026 à 0 h 30 heure de Paris = 14 mai 22 h 30 UTC : l'âge est encore 14.
    const parisJustAfterMidnight = new Date('2026-05-15T00:30:00+02:00');
    expect(ageFromBirthdate('2011-05-15', parisJustAfterMidnight)).toBe(14);
    // Quelques heures plus tard (même jour UTC), l'anniversaire est atteint.
    expect(
      ageFromBirthdate('2011-05-15', new Date('2026-05-15T03:00:00Z')),
    ).toBe(15);
  });
});

describe('birthMonthOf', () => {
  it('keeps the year and month and forces the first day', () => {
    expect(birthMonthOf('1990-05-14')).toBe('1990-05-01');
    expect(birthMonthOf('2000-12-31')).toBe('2000-12-01');
    expect(birthMonthOf('1960-01-01')).toBe('1960-01-01');
  });

  it('keeps four digits for a year below 1000', () => {
    expect(birthMonthOf('0100-07-14')).toBe('0100-07-01');
  });

  it('never exposes the real day', () => {
    expect(birthMonthOf('1990-05-14')).not.toContain('14');
  });

  it('throws on an invalid date (a bug upstream, not user input)', () => {
    expect(() => birthMonthOf('1990-02-30')).toThrow(/Invalid birthdate/);
    expect(() => birthMonthOf('abc')).toThrow(/Invalid birthdate/);
  });
});

describe('formatBirthdate', () => {
  it('formats AAAA-MM-JJ as JJ/MM/AAAA, keeping zero padding', () => {
    expect(formatBirthdate('1990-05-04')).toBe('04/05/1990');
    expect(formatBirthdate('2000-12-31')).toBe('31/12/2000');
  });

  it('returns an invalid value unchanged', () => {
    expect(formatBirthdate('not-a-date')).toBe('not-a-date');
    expect(formatBirthdate('1990-02-30')).toBe('1990-02-30');
  });
});
