import { describe, it, expect, afterEach, vi } from 'vitest';
import type { z } from 'zod';
import {
  confirmTotpSchema,
  loginWithCodeSchema,
  resetPasswordSchema,
  resetPasswordWithCodeSchema,
  setTwoFactorSchema,
  signupSchema,
  trustTokenSchema,
  verifyTwoFactorSchema,
} from './auth.schema.js';
import { adminActionSchema, createAdminSchema } from './admin.schema.js';
import { currentPasswordSchema, emailSchema } from './fields.schema.js';
import { passwordSchema } from './password.schema.js';

/**
 * Messages affichés tels quels par les formulaires (web et mobile) : chaque
 * refus doit garder son texte, rattaché au bon champ.
 */
function issuesOf(schema: z.ZodType, input: unknown): [string, string][] {
  const result = schema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => [
    issue.path.join('.'),
    issue.message,
  ]);
}

const VALID_PASSWORD = 'Valid-Password1!';

describe('messages shown to the user', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('email: invalid format, then too long', () => {
    expect(issuesOf(emailSchema, 'nope')).toEqual([
      ['', "Format d'email invalide"],
    ]);
    expect(issuesOf(emailSchema, `${'a'.repeat(250)}@x.io`)).toEqual([
      ['', "L'email est trop long"],
    ]);
  });

  it('first and last names: required, then bounded', () => {
    expect(
      issuesOf(createAdminSchema, {
        firstName: '',
        lastName: '',
        email: 'a@b.io',
      }),
    ).toEqual([
      ['firstName', 'Le prénom est requis'],
      ['lastName', 'Le nom est requis'],
    ]);
    expect(
      issuesOf(createAdminSchema, {
        firstName: 'a'.repeat(101),
        lastName: 'a'.repeat(101),
        email: 'a@b.io',
      }),
    ).toEqual([
      ['firstName', 'Le prénom ne doit pas dépasser 100 caractères'],
      ['lastName', 'Le nom ne doit pas dépasser 100 caractères'],
    ]);
  });

  it('current password: required, then bounded', () => {
    expect(issuesOf(currentPasswordSchema, '')).toEqual([
      ['', 'Le mot de passe est requis'],
    ]);
    expect(issuesOf(currentPasswordSchema, 'a'.repeat(257))).toEqual([
      ['', 'Mot de passe trop long'],
    ]);
  });

  it('password of the acting admin: required', () => {
    expect(issuesOf(adminActionSchema, { password: '' })).toEqual([
      ['password', 'Le mot de passe est requis'],
    ]);
  });

  it('chosen password: bounded with its own message', () => {
    expect(
      issuesOf(passwordSchema, `${VALID_PASSWORD}${'a'.repeat(120)}`),
    ).toEqual([['', 'Le mot de passe ne doit pas dépasser 128 caractères.']]);
  });

  it('signup: names, gender and birthdate required', () => {
    const issues = issuesOf(signupSchema, {
      email: 'a@b.io',
      password: VALID_PASSWORD,
      firstName: '',
      lastName: '',
      birthdate: '',
      rgpdConsent: true,
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        ['firstName', 'Le prénom est requis'],
        ['lastName', 'Le nom est requis'],
        ['gender', 'Le sexe est requis'],
        ['birthdate', 'La date de naissance est requise'],
      ]),
    );
  });

  it('signup: refuses a birthdate of today (age 0)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));

    const issues = issuesOf(signupSchema, {
      email: 'a@b.io',
      password: VALID_PASSWORD,
      firstName: 'Ada',
      lastName: 'Lovelace',
      gender: 'FEMALE',
      birthdate: '2026-12-23',
      rgpdConsent: true,
    });

    expect(issues).toContainEqual([
      'birthdate',
      'Vous devez avoir au moins 15 ans',
    ]);
  });

  it('second-factor trust token and reset token', () => {
    expect(issuesOf(trustTokenSchema, 'x')).toEqual([
      ['', "Jeton d'appareil invalide"],
    ]);
    expect(
      issuesOf(resetPasswordSchema, {
        token: 'x',
        newPassword: VALID_PASSWORD,
      }),
    ).toEqual([['token', 'Token invalide']]);
  });

  it('reset by code: accepts the email, the code and the new password', () => {
    const input = {
      email: 'a@b.io',
      code: '012345',
      newPassword: VALID_PASSWORD,
    };
    expect(resetPasswordWithCodeSchema.parse(input)).toEqual(input);
    expect(
      issuesOf(resetPasswordWithCodeSchema, { ...input, code: '12345' }),
    ).toEqual([['code', 'Code invalide (6 chiffres)']]);
  });

  it.each([
    ['login with code', loginWithCodeSchema, { email: 'a@b.io' }],
    ['second factor', verifyTwoFactorSchema, { challengeToken: 'challenge' }],
    ['TOTP confirmation', confirmTotpSchema, {}],
  ])('6-digit code of the %s', (_label, schema, rest) => {
    expect(issuesOf(schema, { ...rest, otp: 'abcdef' })).toEqual([
      ['otp', 'Code invalide'],
    ]);
  });

  it('second factor: the code is trimmed before being checked', () => {
    expect(
      verifyTwoFactorSchema.parse({
        challengeToken: 'challenge',
        otp: ' 123456 ',
      }),
    ).toEqual({ challengeToken: 'challenge', otp: '123456' });
  });

  it('disabling the second factor asks for the password, on its field', () => {
    expect(issuesOf(setTwoFactorSchema, { enabled: false })).toEqual([
      [
        'password',
        'Le mot de passe est requis pour désactiver la double authentification',
      ],
    ]);
  });
});
