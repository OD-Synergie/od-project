import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDuration, tokenLifetimes } from './token-lifetimes';

describe('parseDuration', () => {
  it.each([
    ['30s', 30_000],
    ['15m', 900_000],
    ['2h', 7_200_000],
    ['7d', 604_800_000],
    ['2w', 1_209_600_000],
    ['1y', 31_536_000_000],
  ])('%s -> %i ms', (value, ms) => {
    expect(parseDuration(value)).toBe(ms);
  });

  it.each(['', '15', 'm', '15 m', '1.5h', '-1d', '0m', 'x15m', '15mx'])(
    'refuses %j',
    (value) => {
      expect(() => parseDuration(value)).toThrow(`Invalid duration: ${value}`);
    },
  );
});

describe('tokenLifetimes', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to 15 minutes and 7 days', () => {
    vi.stubEnv('ACCESS_TOKEN_EXPIRATION', undefined);
    vi.stubEnv('REFRESH_TOKEN_EXPIRATION', undefined);
    expect(tokenLifetimes()).toEqual({
      accessMs: 900_000,
      refreshMs: 604_800_000,
    });
  });

  it('follows the environment', () => {
    vi.stubEnv('ACCESS_TOKEN_EXPIRATION', '1h');
    vi.stubEnv('REFRESH_TOKEN_EXPIRATION', '30d');
    expect(tokenLifetimes()).toEqual({
      accessMs: 3_600_000,
      refreshMs: 2_592_000_000,
    });
  });
});
