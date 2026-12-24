import { describe, it, expect } from 'vitest';
import {
  loginSchema,
  signupSchema,
  verifyEmailCodeSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  loginWithCodeSchema,
  resendLoginCodeSchema,
  verifyTwoFactorSchema,
  resendTwoFactorSchema,
  setTwoFactorSchema,
  changePasswordSchema,
  mobileLoginSchema,
  startTotpSchema,
  confirmTotpSchema,
  replaceTotpSchema,
  trustTokenSchema,
  resetPasswordWithCodeSchema,
} from './auth.schema.js';

const VALID_PASSWORD = 'Abcdef1!ghij';

// L'âge est calculé en années pleines (année UTC du jour moins année de naissance),
// donc on dérive les années de naissance de l'année courante pour rester stable
// quelle que soit la date d'exécution des tests.
const pad = (n: number) => String(n).padStart(2, '0');
const today = new Date();
const currentYear = today.getUTCFullYear();
/** Date `AAAA-MM-JJ` d'il y a `years` ans, décalée de `dayShift` jours (négatif = plus tôt). */
const isoYearsAgo = (years: number, dayShift = 0) => {
  const d = new Date(
    Date.UTC(
      currentYear - years,
      today.getUTCMonth(),
      today.getUTCDate() + dayShift,
    ),
  );
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

describe('loginSchema', () => {
  it('accepts a valid email + password pair', () => {
    const result = loginSchema.safeParse({
      email: 'user@example.com',
      password: VALID_PASSWORD,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a malformed email', () => {
    const result = loginSchema.safeParse({
      email: 'not-an-email',
      password: VALID_PASSWORD,
    });
    expect(result.success).toBe(false);
  });

  it('accepts a password outside the policy: it only applies when a password is chosen', () => {
    const result = loginSchema.safeParse({
      email: 'user@example.com',
      password: 'weak',
    });
    expect(result.success).toBe(true);
  });

  it('rejects an empty or oversized password, and an oversized email', () => {
    const email = 'user@example.com';
    expect(loginSchema.safeParse({ email, password: '' }).success).toBe(false);
    expect(
      loginSchema.safeParse({ email, password: 'a'.repeat(257) }).success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({
        email: `${'a'.repeat(250)}@example.com`,
        password: VALID_PASSWORD,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    const result = loginSchema.safeParse({
      email: 'user@example.com',
      password: VALID_PASSWORD,
      extra: 'nope',
    });
    expect(result.success).toBe(false);
  });
});

describe('signupSchema', () => {
  const base = {
    email: 'user@example.com',
    password: VALID_PASSWORD,
    firstName: 'Ada',
    lastName: 'Lovelace',
    gender: 'FEMALE' as const,
    birthdate: isoYearsAgo(30),
  };

  it('accepts a complete valid signup payload', () => {
    expect(signupSchema.safeParse(base).success).toBe(true);
  });

  it('applies the password policy, unlike the login', () => {
    expect(signupSchema.safeParse({ ...base, password: 'weak' }).success).toBe(
      false,
    );
    expect(
      signupSchema.safeParse({
        ...base,
        password: `${VALID_PASSWORD}${'a'.repeat(128)}`,
      }).success,
    ).toBe(false);
  });

  it('rejects names over 100 characters', () => {
    expect(
      signupSchema.safeParse({ ...base, firstName: 'a'.repeat(101) }).success,
    ).toBe(false);
    expect(
      signupSchema.safeParse({ ...base, lastName: 'a'.repeat(101) }).success,
    ).toBe(false);
  });

  it('rejects a bad email', () => {
    expect(signupSchema.safeParse({ ...base, email: 'bad' }).success).toBe(
      false,
    );
  });

  it('rejects an empty first name', () => {
    expect(signupSchema.safeParse({ ...base, firstName: '' }).success).toBe(
      false,
    );
  });

  it('rejects an empty last name', () => {
    expect(signupSchema.safeParse({ ...base, lastName: '' }).success).toBe(
      false,
    );
  });

  it('accepts MALE and FEMALE genders', () => {
    expect(signupSchema.safeParse({ ...base, gender: 'MALE' }).success).toBe(
      true,
    );
    expect(signupSchema.safeParse({ ...base, gender: 'FEMALE' }).success).toBe(
      true,
    );
  });

  it('rejects an unknown gender', () => {
    expect(signupSchema.safeParse({ ...base, gender: 'OTHER' }).success).toBe(
      false,
    );
  });

  const birthdateMessages = (birthdate: unknown) =>
    signupSchema
      .safeParse({ ...base, birthdate })
      .error?.issues.filter((i) => i.path[0] === 'birthdate')
      .map((i) => i.message);

  it('rejects a missing birthdate', () => {
    const { birthdate: _omit, ...rest } = base;
    expect(signupSchema.safeParse(rest).success).toBe(false);
    expect(birthdateMessages(undefined)).toEqual([
      'La date de naissance est requise',
    ]);
  });

  it('rejects an empty birthdate with a single message', () => {
    expect(birthdateMessages('')).toEqual(['La date de naissance est requise']);
  });

  it.each([
    '1995',
    '1995-5-1',
    '05/14/1990',
    '14-05-1990',
    'abc',
    '1990-13-01',
    '1990-00-10',
    '1990-02-30',
    '2023-02-29',
  ])('rejects the malformed or impossible date %s', (value) => {
    expect(birthdateMessages(value)).toEqual([
      'Date de naissance invalide (format AAAA-MM-JJ)',
    ]);
  });

  it('rejects a non-string birthdate', () => {
    expect(signupSchema.safeParse({ ...base, birthdate: 1995 }).success).toBe(
      false,
    );
  });

  it('accepts a real 29 February in a leap year', () => {
    expect(
      signupSchema.safeParse({ ...base, birthdate: '2000-02-29' }).success,
    ).toBe(true);
  });

  it('accepts exactly 15 on the birthday itself', () => {
    expect(
      signupSchema.safeParse({ ...base, birthdate: isoYearsAgo(15) }).success,
    ).toBe(true);
  });

  it('rejects the day before the 15th birthday (still 14)', () => {
    // Né il y a 15 ans moins un jour : l'anniversaire est demain.
    expect(birthdateMessages(isoYearsAgo(15, 1))).toEqual([
      'Vous devez avoir au moins 15 ans',
    ]);
  });

  it('accepts the day after the 15th birthday', () => {
    expect(
      signupSchema.safeParse({ ...base, birthdate: isoYearsAgo(15, -1) })
        .success,
    ).toBe(true);
  });

  it.each([5, 12, 14])(
    'rejects a %i-year-old with the 15-year message',
    (age) => {
      expect(birthdateMessages(isoYearsAgo(age))).toEqual([
        'Vous devez avoir au moins 15 ans',
      ]);
    },
  );

  it('accepts the upper age boundary (120 years old)', () => {
    expect(
      signupSchema.safeParse({ ...base, birthdate: isoYearsAgo(120) }).success,
    ).toBe(true);
  });

  it('rejects above the upper age boundary (121 years old) without mentioning 15', () => {
    expect(birthdateMessages(isoYearsAgo(121, -1))).toEqual([
      'Date de naissance invalide',
    ]);
  });

  it('rejects a date in the future with its own message only', () => {
    expect(birthdateMessages(isoYearsAgo(-1))).toEqual([
      'La date de naissance ne peut pas être dans le futur',
    ]);
  });

  it('rejects unknown keys (strict)', () => {
    expect(signupSchema.safeParse({ ...base, nickname: 'x' }).success).toBe(
      false,
    );
  });
});

describe('verifyEmailCodeSchema', () => {
  const base = { email: 'user@example.com', code: '042917' };

  it('accepts an email and a 6-digit code', () => {
    expect(verifyEmailCodeSchema.safeParse(base).success).toBe(true);
  });

  it('keeps a leading zero (the code is a string)', () => {
    expect(
      verifyEmailCodeSchema.safeParse({ ...base, code: '000000' }).success,
    ).toBe(true);
  });

  it.each([
    '12345',
    '1234567',
    'abcdef',
    '12 456',
    '１２３４５６',
    '',
    '12345a',
  ])('rejects the code %j', (code) => {
    const result = verifyEmailCodeSchema.safeParse({ ...base, code });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toEqual([
      'Code invalide',
    ]);
  });

  it('rejects a numeric code (must be sent as text)', () => {
    expect(
      verifyEmailCodeSchema.safeParse({ ...base, code: 123456 }).success,
    ).toBe(false);
  });

  it('rejects a bad email', () => {
    expect(
      verifyEmailCodeSchema.safeParse({ ...base, email: 'nope' }).success,
    ).toBe(false);
  });

  it('rejects missing fields and unknown keys (strict)', () => {
    expect(verifyEmailCodeSchema.safeParse({ email: base.email }).success).toBe(
      false,
    );
    expect(verifyEmailCodeSchema.safeParse({ code: base.code }).success).toBe(
      false,
    );
    expect(verifyEmailCodeSchema.safeParse({ ...base, extra: 1 }).success).toBe(
      false,
    );
  });
});

describe('resendVerificationSchema', () => {
  it('accepts a valid email', () => {
    expect(
      resendVerificationSchema.safeParse({ email: 'user@example.com' }).success,
    ).toBe(true);
  });

  it('rejects a malformed email', () => {
    expect(resendVerificationSchema.safeParse({ email: 'bad' }).success).toBe(
      false,
    );
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      resendVerificationSchema.safeParse({
        email: 'user@example.com',
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('forgotPasswordSchema', () => {
  it('accepts a valid email', () => {
    expect(
      forgotPasswordSchema.safeParse({ email: 'user@example.com' }).success,
    ).toBe(true);
  });

  it('rejects a malformed email', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'bad' }).success).toBe(
      false,
    );
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      forgotPasswordSchema.safeParse({
        email: 'user@example.com',
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('resetPasswordSchema', () => {
  const validToken = 'a'.repeat(64);

  it('accepts a valid token + password pair', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: validToken,
        newPassword: VALID_PASSWORD,
      }).success,
    ).toBe(true);
  });

  it('rejects a token of the wrong length', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: 'a'.repeat(63),
        newPassword: VALID_PASSWORD,
      }).success,
    ).toBe(false);
  });

  it('rejects a token with non-hex characters', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: 'g'.repeat(64),
        newPassword: VALID_PASSWORD,
      }).success,
    ).toBe(false);
  });

  it('rejects a token with a non-hex prefix (start anchor)', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: 'z' + 'a'.repeat(64),
        newPassword: VALID_PASSWORD,
      }).success,
    ).toBe(false);
  });

  it('rejects a token with a non-hex suffix (end anchor)', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: 'a'.repeat(64) + 'z',
        newPassword: VALID_PASSWORD,
      }).success,
    ).toBe(false);
  });

  it('rejects a password that violates the policy', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: validToken,
        newPassword: 'weak',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      resetPasswordSchema.safeParse({
        token: validToken,
        newPassword: VALID_PASSWORD,
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('loginWithCodeSchema', () => {
  it('accepts a valid email + 6-digit code pair', () => {
    expect(
      loginWithCodeSchema.safeParse({
        email: 'user@example.com',
        otp: '123456',
      }).success,
    ).toBe(true);
  });

  it('rejects a code shorter than 6 digits', () => {
    expect(
      loginWithCodeSchema.safeParse({
        email: 'user@example.com',
        otp: '12345',
      }).success,
    ).toBe(false);
  });

  it('rejects a code with non-digit characters', () => {
    expect(
      loginWithCodeSchema.safeParse({
        email: 'user@example.com',
        otp: '12345a',
      }).success,
    ).toBe(false);
  });

  it('rejects a code with extra leading digits (start anchor)', () => {
    expect(
      loginWithCodeSchema.safeParse({
        email: 'user@example.com',
        otp: '7123456',
      }).success,
    ).toBe(false);
  });

  it('rejects a code with extra trailing digits (end anchor)', () => {
    expect(
      loginWithCodeSchema.safeParse({
        email: 'user@example.com',
        otp: '1234567',
      }).success,
    ).toBe(false);
  });

  it('rejects a malformed email', () => {
    expect(
      loginWithCodeSchema.safeParse({ email: 'bad', otp: '123456' }).success,
    ).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      loginWithCodeSchema.safeParse({
        email: 'user@example.com',
        otp: '123456',
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('resendLoginCodeSchema', () => {
  it('accepts a valid email', () => {
    expect(
      resendLoginCodeSchema.safeParse({ email: 'user@example.com' }).success,
    ).toBe(true);
  });

  it('rejects a malformed email', () => {
    expect(resendLoginCodeSchema.safeParse({ email: 'bad' }).success).toBe(
      false,
    );
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      resendLoginCodeSchema.safeParse({
        email: 'user@example.com',
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('verifyTwoFactorSchema', () => {
  it('accepts a challenge token and a 6-digit code', () => {
    expect(
      verifyTwoFactorSchema.safeParse({ challengeToken: 'tok', otp: '012345' })
        .success,
    ).toBe(true);
  });

  it('rejects anything but 6 digits (no backup codes anymore)', () => {
    for (const otp of [
      '12345',
      '1234567',
      'abcdef',
      '',
      'ABCD-EFGH',
      'ABCD--EFGH',
      'ABCD-EFG',
      'ABCD-EFGHJ',
      'ABC!-EFGH',
    ]) {
      expect(
        verifyTwoFactorSchema.safeParse({ challengeToken: 'tok', otp }).success,
      ).toBe(false);
    }
  });

  it('rejects an empty or oversized challenge token', () => {
    expect(
      verifyTwoFactorSchema.safeParse({ challengeToken: '', otp: '123456' })
        .success,
    ).toBe(false);
    expect(
      verifyTwoFactorSchema.safeParse({
        challengeToken: 'x'.repeat(2049),
        otp: '123456',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      verifyTwoFactorSchema.safeParse({
        challengeToken: 'tok',
        otp: '123456',
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('resendTwoFactorSchema', () => {
  it('accepts a challenge token only', () => {
    expect(
      resendTwoFactorSchema.safeParse({ challengeToken: 'tok' }).success,
    ).toBe(true);
    expect(
      resendTwoFactorSchema.safeParse({ challengeToken: 'tok', otp: '1' })
        .success,
    ).toBe(false);
  });
});

describe('setTwoFactorSchema', () => {
  it('enables without a password', () => {
    expect(setTwoFactorSchema.safeParse({ enabled: true }).success).toBe(true);
  });

  it('requires the password to disable', () => {
    expect(setTwoFactorSchema.safeParse({ enabled: false }).success).toBe(
      false,
    );
    expect(
      setTwoFactorSchema.safeParse({ enabled: false, password: 'secret' })
        .success,
    ).toBe(true);
  });

  it('rejects an empty password and unknown keys', () => {
    expect(
      setTwoFactorSchema.safeParse({ enabled: false, password: '' }).success,
    ).toBe(false);
    expect(
      setTwoFactorSchema.safeParse({ enabled: true, extra: 1 }).success,
    ).toBe(false);
  });
});

describe('mobileLoginSchema', () => {
  const base = { email: 'user@example.com', password: VALID_PASSWORD };

  it('accepts credentials with or without a trust token', () => {
    expect(mobileLoginSchema.safeParse(base).success).toBe(true);
    expect(
      mobileLoginSchema.safeParse({ ...base, trustToken: 'a'.repeat(64) })
        .success,
    ).toBe(true);
  });

  it('rejects a malformed trust token and unknown keys', () => {
    expect(
      mobileLoginSchema.safeParse({ ...base, trustToken: 'xyz' }).success,
    ).toBe(false);
    expect(
      mobileLoginSchema.safeParse({ ...base, trustToken: 'A'.repeat(64) })
        .success,
    ).toBe(false);
    expect(mobileLoginSchema.safeParse({ ...base, extra: 1 }).success).toBe(
      false,
    );
  });
});

describe('startTotpSchema', () => {
  it('requires the current password', () => {
    expect(startTotpSchema.safeParse({ password: 'secret' }).success).toBe(
      true,
    );
    expect(startTotpSchema.safeParse({ password: '' }).success).toBe(false);
    expect(startTotpSchema.safeParse({}).success).toBe(false);
    expect(
      startTotpSchema.safeParse({ password: 'x'.repeat(257) }).success,
    ).toBe(false);
  });

  it('rejects unknown keys (strict)', () => {
    expect(
      startTotpSchema.safeParse({ password: 'secret', extra: 1 }).success,
    ).toBe(false);
  });
});

describe('confirmTotpSchema', () => {
  it('accepts exactly 6 digits, trimmed', () => {
    expect(confirmTotpSchema.parse({ otp: ' 012345 ' })).toEqual({
      otp: '012345',
    });
  });

  it('rejects a backup code or anything else', () => {
    for (const otp of ['ABCD-EFGH', '12345', '1234567', '']) {
      expect(confirmTotpSchema.safeParse({ otp }).success).toBe(false);
    }
  });
});

describe('replaceTotpSchema', () => {
  it('requires the password and a 6-digit code of the current app', () => {
    expect(
      replaceTotpSchema.safeParse({ password: 'secret', otp: '123456' })
        .success,
    ).toBe(true);
    for (const value of [
      { password: 'secret' },
      { otp: '123456' },
      { password: 'secret', otp: 'ABCD-EFGH' },
      { password: 'secret', otp: '123456', extra: 1 },
    ]) {
      expect(replaceTotpSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe('strict formats (nothing before, nothing after)', () => {
  const TOKEN = 'a'.repeat(64);

  it.each([
    ['text before', `x${TOKEN}`],
    ['text after', `${TOKEN}x`],
  ])('trust token: refuses %s a valid token', (_label, value) => {
    expect(trustTokenSchema.safeParse(value).success).toBe(false);
  });

  it.each([
    ['text before', 'x123456'],
    ['text after', '123456x'],
  ])('reset code: refuses %s a valid code', (_label, code) => {
    expect(
      resetPasswordWithCodeSchema.safeParse({
        email: 'a@b.io',
        code,
        newPassword: 'Valid-Password1!',
      }).success,
    ).toBe(false);
  });
});

describe('changePasswordSchema', () => {
  const valid = {
    currentPassword: 'whatever',
    newPassword: 'NewPassword123!',
  };

  it('accepts any current password and a new one that follows the policy', () => {
    expect(changePasswordSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a new password identical to the current one, on that field', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: valid.newPassword,
      newPassword: valid.newPassword,
    });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['newPassword'],
        message: "Le nouveau mot de passe doit être différent de l'actuel",
      }),
    ]);
  });

  it.each([
    { ...valid, currentPassword: '' },
    { ...valid, newPassword: 'weak' },
    { newPassword: valid.newPassword },
    { ...valid, extra: 1 },
  ])('rejects %j', (body) => {
    expect(changePasswordSchema.safeParse(body).success).toBe(false);
  });
});
