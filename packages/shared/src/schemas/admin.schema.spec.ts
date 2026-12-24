import { describe, it, expect } from 'vitest';
import {
  adminActionSchema,
  createAdminRequestSchema,
  createAdminSchema,
} from './admin.schema.js';

describe('createAdminSchema', () => {
  const base = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'admin@example.com',
  };

  it('accepts a complete valid admin payload', () => {
    expect(createAdminSchema.safeParse(base).success).toBe(true);
  });

  it('rejects an empty first name', () => {
    expect(
      createAdminSchema.safeParse({ ...base, firstName: '' }).success,
    ).toBe(false);
  });

  it('rejects an empty last name', () => {
    expect(createAdminSchema.safeParse({ ...base, lastName: '' }).success).toBe(
      false,
    );
  });

  it('rejects a malformed email', () => {
    expect(createAdminSchema.safeParse({ ...base, email: 'bad' }).success).toBe(
      false,
    );
  });

  it('rejects a password in the form: the new admin sets it after receiving the code', () => {
    expect(
      createAdminSchema.safeParse({ ...base, password: 'Abcdef1!ghij' })
        .success,
    ).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      createAdminSchema.safeParse({ ...base, role: 'ADMIN' }).success,
    ).toBe(false);
  });
});

describe('adminActionSchema', () => {
  it('requires the password of the acting admin', () => {
    expect(adminActionSchema.safeParse({ password: 'secret' }).success).toBe(
      true,
    );
    expect(adminActionSchema.safeParse({}).success).toBe(false);
    expect(adminActionSchema.safeParse({ password: '' }).success).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      adminActionSchema.safeParse({ password: 'secret', otp: '123456' })
        .success,
    ).toBe(false);
  });
});

describe('createAdminRequestSchema', () => {
  const admin = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'admin@example.com',
  };

  it('requires the new admin and the password of the acting admin', () => {
    expect(
      createAdminRequestSchema.safeParse({ ...admin, password: 'secret' })
        .success,
    ).toBe(true);
    expect(createAdminRequestSchema.safeParse(admin).success).toBe(false);
  });

  it('keeps the validation of the new admin', () => {
    expect(
      createAdminRequestSchema.safeParse({
        ...admin,
        email: 'bad',
        password: 'secret',
      }).success,
    ).toBe(false);
  });
});
