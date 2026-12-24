import { describe, it, expect } from 'vitest';
import { UserInfosAdapter } from './user-infos.adapter';
import { Gender } from '../entities/user';
import type { UserInfos as PrismaUserInfos } from '@od-project/db-schema';

const birthdate = '1990-05-17';
const birthMonth = new Date(Date.UTC(1990, 4, 1));

describe('UserInfosAdapter.toDomain', () => {
  it('maps a MALE row, preserving the full birthdate and rgpdConsent', () => {
    const result = UserInfosAdapter.toDomain({
      userId: 'user-1',
      gender: 'MALE',
      birthdate,
      birthMonth,
      rgpdConsent: true,
    } as unknown as PrismaUserInfos);

    expect(result).toEqual({
      userId: 'user-1',
      gender: Gender.MALE,
      birthdate,
      rgpdConsent: true,
    });
  });

  it('does not expose the clear-text birth month (internal, for SQL stats)', () => {
    const result = UserInfosAdapter.toDomain({
      userId: 'user-1',
      gender: 'MALE',
      birthdate,
      birthMonth,
      rgpdConsent: true,
    } as unknown as PrismaUserInfos);
    expect(result).not.toHaveProperty('birthMonth');
  });

  it('maps a FEMALE row', () => {
    const result = UserInfosAdapter.toDomain({
      userId: 'user-2',
      gender: 'FEMALE',
      birthdate,
      birthMonth,
      rgpdConsent: false,
    } as unknown as PrismaUserInfos);

    expect(result.gender).toBe(Gender.FEMALE);
    expect(result.rgpdConsent).toBe(false);
  });
});

describe('UserInfosAdapter.toPrismaCreate', () => {
  const input = {
    userId: 'user-1',
    gender: Gender.MALE,
    birthdate,
    rgpdConsent: false,
  };

  it('writes the full birthdate AND the month, from a single source', () => {
    expect(UserInfosAdapter.toPrismaCreate(input)).toEqual({
      userId: 'user-1',
      gender: Gender.MALE,
      rgpdConsent: false,
      birthdate, // clair : ENABLE_DATA_ENCRYPTION=false dans la config de test
      birthMonth,
    });
  });

  it('always forces the first day of the month, whatever the real day', () => {
    for (const day of ['01', '14', '28', '31']) {
      const { birthMonth: month } = UserInfosAdapter.toPrismaCreate({
        ...input,
        birthdate: `1990-05-${day}`,
      });
      expect(month.toISOString()).toBe('1990-05-01T00:00:00.000Z');
    }
  });

  it('refuses an invalid date instead of storing garbage', () => {
    expect(() =>
      UserInfosAdapter.toPrismaCreate({ ...input, birthdate: '1990-02-30' }),
    ).toThrow(/Invalid birthdate/);
  });
});
