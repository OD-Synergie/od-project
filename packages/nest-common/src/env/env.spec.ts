import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';
import { createEnvValidator } from './env';

/** Comme web-back : un secret de plus que le socle. */
const validateEnv = createEnvValidator({
  extra: { COOKIE_SECRET: z.string().min(32) },
  strongSecrets: ['JWT_SECRET', 'COOKIE_SECRET'],
});

const STRONG_KEY =
  'e102a78ac5887d39569c30527165c65fc1db8348cb12ad8958289cd11377ff87';
const STRONG_INDEX_KEY =
  '7b1f0c8e2a94d3566e0f1a2b3c4d5e6f8091a2b3c4d5e6f708192a3b4c5d6e7f';

describe('validateEnv', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      BLIND_INDEX_KEY: STRONG_INDEX_KEY,
      JWT_SECRET:
        '6404d896d47847bda528ba1538d970a26b23b83a7ad6b0a5c03c911ad2f1245e',
      COOKIE_SECRET:
        '589f118c599d7ca71e57c537f2f0ab541f205bb737738a9ff882bcbe7f7b5970',
      // Production exige Brevo : la base des tests le configure, les cas qui
      // portent sur l'adaptateur le changent.
      MAILER_ADAPTER: 'brevo',
      BREVO_API_KEY: 'key',
      BREVO_FROM_EMAIL: 'noreply@example.com',
      BREVO_FROM_NAME: 'Example',
    };
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it('should pass with valid environment variables', () => {
    expect(() => validateEnv()).not.toThrow();
  });

  it('should fail when DATABASE_URL is missing', () => {
    delete process.env.DATABASE_URL;
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should fail when DATABASE_URL has wrong format', () => {
    process.env.DATABASE_URL = 'mysql://invalid';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should fail when JWT_SECRET is too short', () => {
    process.env.JWT_SECRET = 'short';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should fail when COOKIE_SECRET is too short', () => {
    process.env.COOKIE_SECRET = 'short';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should require ENCRYPTION_KEY when encryption is enabled', () => {
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    delete process.env.ENCRYPTION_KEY;
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should reject an ENCRYPTION_KEY that is not 64 hex characters', () => {
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = 'a'.repeat(32);
    expect(() => validateEnv()).toThrow('process.exit called');
    process.env.ENCRYPTION_KEY = 'g'.repeat(64);
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should not require ENCRYPTION_KEY when encryption is disabled', () => {
    process.env.ENABLE_DATA_ENCRYPTION = 'false';
    delete process.env.ENCRYPTION_KEY;
    expect(() => validateEnv()).not.toThrow();
  });

  it('should fail when NODE_ENV=production and ENABLE_DATA_ENCRYPTION is not true', () => {
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DATA_ENCRYPTION = 'false';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should pass in production when ENABLE_DATA_ENCRYPTION=true with valid ENCRYPTION_KEY', () => {
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = STRONG_KEY;
    process.env.FRONT_URL = 'https://example.com';
    expect(() => validateEnv()).not.toThrow();
  });

  describe('in production', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'production';
      process.env.ENABLE_DATA_ENCRYPTION = 'true';
      process.env.ENCRYPTION_KEY = STRONG_KEY;
      process.env.FRONT_URL = 'https://example.com';
    });

    it('boots with a complete production configuration', () => {
      expect(() => validateEnv()).not.toThrow();
    });

    it.each([
      ['JWT_SECRET', 'not-hex-but-long-enough-0123456789abcdefghij'],
      ['JWT_SECRET', 'ab'.repeat(32)],
      ['COOKIE_SECRET', 'not-hex-but-long-enough-0123456789abcdefghij'],
      ['COOKIE_SECRET', '0'.repeat(64)],
    ])('refuses a weak or non-hex %s', (name, value) => {
      process.env[name] = value;
      expect(() => validateEnv()).toThrow('process.exit called');
    });

    it.each([
      ['ENABLE_DATA_ENCRYPTION', 'false'],
      ['ENCRYPTION_KEY', 'a'.repeat(64)],
      ['MAILER_ADAPTER', 'in-memory'],
      ['FRONT_URL', undefined],
      ['BREVO_API_KEY', undefined],
    ])('names %s as the only problem when it is %j', (name, value) => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;

      expect(() => validateEnv()).toThrow('process.exit called');
      const report = vi.mocked(console.error).mock.calls.at(-1)?.[0] as string;
      expect(report.split('\n')).toEqual([
        expect.stringMatching(new RegExp(`^  - ${name}: `)),
      ]);
    });
  });

  it('keeps accepting non-hex secrets of 32+ characters outside production', () => {
    process.env.JWT_SECRET = 'not-hex-but-long-enough-0123456789abcdefghij';
    process.env.COOKIE_SECRET = 'not-hex-but-long-enough-0123456789abcdefghij';
    expect(() => validateEnv()).not.toThrow();
  });

  it('should fail in production when FRONT_URL is not set (no silent dev placeholder)', () => {
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = STRONG_KEY;
    delete process.env.FRONT_URL;
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should default FRONT_URL to the dev origin outside production', () => {
    delete process.env.FRONT_URL;
    validateEnv();
    expect(process.env.FRONT_URL).toBe('https://mondomain.localhost');
  });

  it('should keep an explicit FRONT_URL untouched', () => {
    process.env.FRONT_URL = 'https://example.com';
    validateEnv();
    expect(process.env.FRONT_URL).toBe('https://example.com');
  });

  it('should fail in production when ENCRYPTION_KEY looks weak', () => {
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should fail in production when BLIND_INDEX_KEY looks weak', () => {
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = STRONG_KEY;
    process.env.BLIND_INDEX_KEY = '0123456789abcdef'.repeat(4);
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should accept a weak-looking key outside production (dev/test)', () => {
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    expect(() => validateEnv()).not.toThrow();
  });

  it('should require BLIND_INDEX_KEY (emailHash is always computed)', () => {
    delete process.env.BLIND_INDEX_KEY;
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should reject a malformed BLIND_INDEX_KEY', () => {
    process.env.BLIND_INDEX_KEY = 'short';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should reject BLIND_INDEX_KEY equal to ENCRYPTION_KEY', () => {
    process.env.ENCRYPTION_KEY = STRONG_KEY;
    process.env.BLIND_INDEX_KEY = STRONG_KEY;
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should accept a valid ENCRYPTION_PREVIOUS_KEYS and reject a malformed one', () => {
    process.env.ENCRYPTION_PREVIOUS_KEYS = `1:${STRONG_KEY}`;
    expect(() => validateEnv()).not.toThrow();
    process.env.ENCRYPTION_PREVIOUS_KEYS = 'garbage';
    expect(() => validateEnv()).toThrow('process.exit called');
    process.env.ENCRYPTION_PREVIOUS_KEYS = '1:short';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should reject a non-numeric ENCRYPTION_KEY_VERSION', () => {
    process.env.ENCRYPTION_KEY_VERSION = '0';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should require the BREVO_* trio when MAILER_ADAPTER=brevo', () => {
    process.env.MAILER_ADAPTER = 'brevo';
    delete process.env.BREVO_API_KEY;
    delete process.env.BREVO_FROM_EMAIL;
    delete process.env.BREVO_FROM_NAME;
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('should pass when MAILER_ADAPTER=brevo with the full BREVO_* trio', () => {
    process.env.MAILER_ADAPTER = 'brevo';
    process.env.BREVO_API_KEY = 'key';
    process.env.BREVO_FROM_EMAIL = 'noreply@example.com';
    process.env.BREVO_FROM_NAME = 'Example';
    expect(() => validateEnv()).not.toThrow();
  });

  it('refuses MAILER_ADAPTER=in-memory in production (codes would be lost)', () => {
    process.env.NODE_ENV = 'production';
    process.env.ENABLE_DATA_ENCRYPTION = 'true';
    process.env.ENCRYPTION_KEY = STRONG_KEY;
    process.env.FRONT_URL = 'https://example.com';
    process.env.MAILER_ADAPTER = 'in-memory';
    expect(() => validateEnv()).toThrow('process.exit called');
  });

  it('accepts MAILER_ADAPTER=in-memory outside production', () => {
    process.env.MAILER_ADAPTER = 'in-memory';
    expect(() => validateEnv()).not.toThrow();
  });

  it.each(['0', '00', '-1', 'abc'])(
    'refuses LOGIN_RECOVERY_THRESHOLD=%j (at least 1)',
    (value) => {
      process.env.LOGIN_RECOVERY_THRESHOLD = value;
      expect(() => validateEnv()).toThrow('process.exit called');
    },
  );

  it('accepts LOGIN_RECOVERY_THRESHOLD=1', () => {
    process.env.LOGIN_RECOVERY_THRESHOLD = '1';
    expect(() => validateEnv()).not.toThrow();
  });
});
