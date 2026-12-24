import { createHash } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { validateEnv } from './env';

// Règles communes aux deux backs : `@od-project/nest-common` (env.spec.ts).
const randomHex = (seed: string) =>
  createHash('sha256').update(seed).digest('hex');

describe('validateEnv', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATABASE_URL', 'postgresql://user:pass@localhost:5432/db');
    vi.stubEnv('FRONT_URL', 'https://example.com');
    vi.stubEnv('ENABLE_DATA_ENCRYPTION', 'true');
    vi.stubEnv('ENCRYPTION_KEY', randomHex('encryption'));
    vi.stubEnv('BLIND_INDEX_KEY', randomHex('index'));
    vi.stubEnv('JWT_SECRET', randomHex('jwt'));
    vi.stubEnv('COOKIE_SECRET', randomHex('cookie'));
    vi.stubEnv('MAILER_ADAPTER', 'brevo');
    vi.stubEnv('BREVO_API_KEY', 'key');
    vi.stubEnv('BREVO_FROM_EMAIL', 'noreply@example.com');
    vi.stubEnv('BREVO_FROM_NAME', 'Example');
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('boots with a complete production configuration', () => {
    expect(() => validateEnv()).not.toThrow();
  });

  it.each([
    ['JWT_SECRET', '0'.repeat(64)],
    ['COOKIE_SECRET', '0'.repeat(64)],
    ['COOKIE_SECRET', 'short'],
    ['COOKIE_SECRET', undefined],
    ['THROTTLE_CSRF_LIMIT', 'many'],
  ])('refuses %s=%j', (name, value) => {
    vi.stubEnv(name, value);
    expect(() => validateEnv()).toThrow('process.exit called');
  });
});
