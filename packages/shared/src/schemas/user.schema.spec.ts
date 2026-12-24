import { describe, it, expect } from 'vitest';
import {
  updateRgpdConsentSchema,
  deleteAccountSchema,
  listUsersQuerySchema,
  searchUserSchema,
} from './user.schema.js';

describe('updateRgpdConsentSchema', () => {
  it('accepts rgpdConsent = true', () => {
    expect(
      updateRgpdConsentSchema.safeParse({ rgpdConsent: true }).success,
    ).toBe(true);
  });

  it('accepts rgpdConsent = false', () => {
    expect(
      updateRgpdConsentSchema.safeParse({ rgpdConsent: false }).success,
    ).toBe(true);
  });

  it('rejects a non-boolean rgpdConsent', () => {
    expect(
      updateRgpdConsentSchema.safeParse({ rgpdConsent: 'true' }).success,
    ).toBe(false);
  });

  it('rejects a missing rgpdConsent', () => {
    expect(updateRgpdConsentSchema.safeParse({}).success).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      updateRgpdConsentSchema.safeParse({ rgpdConsent: true, extra: 1 })
        .success,
    ).toBe(false);
  });
});

describe('deleteAccountSchema', () => {
  it('accepts a non-empty password', () => {
    expect(deleteAccountSchema.safeParse({ password: 'x' }).success).toBe(true);
  });

  it('rejects an empty or missing password', () => {
    expect(deleteAccountSchema.safeParse({ password: '' }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({}).success).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      deleteAccountSchema.safeParse({ password: 'x', extra: 1 }).success,
    ).toBe(false);
  });
});

describe('listUsersQuerySchema', () => {
  it('defaults to the first page', () => {
    expect(listUsersQuerySchema.parse({})).toEqual({ page: 1 });
  });

  it('reads the page from a query string', () => {
    expect(listUsersQuerySchema.parse({ page: '3' })).toEqual({ page: 3 });
  });

  it.each([
    { page: '0' },
    { page: '1.5' },
    { page: 'abc' },
    { page: '100001' },
    { email: 'jane@example.com' },
  ])('rejects %j', (query) => {
    expect(listUsersQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('searchUserSchema', () => {
  it('takes one exact email', () => {
    const body = { email: 'jane@example.com' };
    expect(searchUserSchema.parse(body)).toEqual(body);
  });

  it.each([{}, { email: 'jane' }, { email: 'jane@example.com', page: 1 }])(
    'rejects %j',
    (body) => {
      expect(searchUserSchema.safeParse(body).success).toBe(false);
    },
  );
});
