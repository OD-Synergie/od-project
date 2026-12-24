import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { auditContext, ensureDeviceId, readDeviceId } from './audit-context';

const VALID = 'a'.repeat(64);
const reqWith = (cookies: unknown, ip = '203.0.113.7') =>
  ({ cookies, ip }) as unknown as Request;

describe('readDeviceId', () => {
  it('returns a well-formed cookie value', () => {
    expect(readDeviceId(reqWith({ __device: VALID }))).toBe(VALID);
  });

  it.each([
    ['missing cookie', {}],
    ['no cookies object', undefined],
    ['wrong length', { __device: 'abc' }],
    ['text before a valid id', { __device: `x${VALID}` }],
    ['text after a valid id', { __device: `${VALID}x` }],
    ['non-hex', { __device: 'z'.repeat(64) }],
    ['uppercase hex', { __device: 'A'.repeat(64) }],
    ['non-string', { __device: 123 }],
    ['an array holding a valid id', { __device: [VALID] }],
  ])('ignores %s', (_label, cookies) => {
    expect(readDeviceId(reqWith(cookies))).toBeUndefined();
  });
});

describe('ensureDeviceId', () => {
  it('reuses an existing id without setting a cookie', () => {
    const res = { cookie: vi.fn() } as unknown as Response;
    expect(ensureDeviceId(reqWith({ __device: VALID }), res)).toBe(VALID);
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('creates a random id and sets a hardened cookie when absent', () => {
    const res = { cookie: vi.fn() } as unknown as Response;
    const id = ensureDeviceId(reqWith({}), res);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(res.cookie).toHaveBeenCalledWith(
      '__device',
      id,
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 1000 * 60 * 60 * 24 * 365 * 2,
      }),
    );
  });

  it('scopes the cookie to COOKIE_DOMAIN when it is set', () => {
    vi.stubEnv('COOKIE_DOMAIN', 'example.com');
    try {
      const res = { cookie: vi.fn() } as unknown as Response;
      ensureDeviceId(reqWith({}), res);
      expect(res.cookie).toHaveBeenCalledWith(
        '__device',
        expect.any(String),
        expect.objectContaining({ domain: 'example.com' }),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('generates a different id each time', () => {
    const res = { cookie: vi.fn() } as unknown as Response;
    expect(ensureDeviceId(reqWith({}), res)).not.toBe(
      ensureDeviceId(reqWith({}), res),
    );
  });

  it('replaces a malformed cookie value', () => {
    const res = { cookie: vi.fn() } as unknown as Response;
    const id = ensureDeviceId(reqWith({ __device: 'bad' }), res);
    expect(id).not.toBe('bad');
    expect(res.cookie).toHaveBeenCalled();
  });
});

describe('auditContext', () => {
  it('returns ip and device id', () => {
    expect(auditContext(reqWith({ __device: VALID }))).toEqual({
      ip: '203.0.113.7',
      deviceId: VALID,
    });
  });

  it('leaves deviceId undefined when absent', () => {
    expect(auditContext(reqWith({}))).toEqual({
      ip: '203.0.113.7',
      deviceId: undefined,
    });
  });
});
