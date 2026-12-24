import { describe, it, expect, afterEach, vi } from 'vitest';
import { throttleLimit } from './throttle';

describe('throttleLimit', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('forces the hardcoded production default and ignores the env var', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('THROTTLE_AUTH_LIMIT', '999');
    expect(throttleLimit('THROTTLE_AUTH_LIMIT')).toBe(5);
  });

  it('reads the env var outside production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('THROTTLE_GLOBAL_LIMIT', '42');
    expect(throttleLimit('THROTTLE_GLOBAL_LIMIT')).toBe(42);
  });

  it('falls back to the default when the env var is unset (non-prod)', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('THROTTLE_REFRESH_LIMIT', undefined);
    expect(throttleLimit('THROTTLE_REFRESH_LIMIT')).toBe(3);
  });
});
