import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import {
  CSRF_SESSION_COOKIE,
  doubleCsrfProtection,
  ensureCsrfSessionId,
  generateCsrfToken,
} from './csrf';

const BROWSER_A = 'a'.repeat(63) + '1';
const BROWSER_B = 'b'.repeat(63) + '2';

function createReqRes(cookies: Record<string, string> = {}) {
  const cookie = vi.fn();
  const req = { cookies } as unknown as Request;
  const res = { cookie } as unknown as Response;
  return { req, res, cookie };
}

/** Obtient un jeton comme le ferait le navigateur via GET /csrf-token. */
function issueToken(sessionId: string) {
  const { req, res, cookie } = createReqRes({
    [CSRF_SESSION_COOKIE]: sessionId,
  });
  const token = generateCsrfToken(req, res);
  const tokenCookie = cookie.mock.calls.find(
    ([name]) => name === '__Host-token',
  );
  return { token, tokenCookie: tokenCookie![1] as string };
}

/** Passe une requête mutante dans le middleware ; renvoie l'erreur éventuelle. */
function protect(cookies: Record<string, string>, headerToken: string) {
  const req = {
    method: 'POST',
    cookies,
    headers: { 'x-csrf-token': headerToken },
  } as unknown as Request;
  const next = vi.fn() as unknown as NextFunction;
  doubleCsrfProtection(req, {} as Response, next);
  return vi.mocked(next).mock.calls[0]?.[0];
}

describe('csrf lib', () => {
  beforeAll(() => {
    process.env.COOKIE_SECRET ??= 'c'.repeat(64);
  });

  it('generates a token and sets the CSRF cookie with secure options', () => {
    const { req, res, cookie } = createReqRes({
      [CSRF_SESSION_COOKIE]: BROWSER_A,
    });
    const token = generateCsrfToken(req, res);

    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThan(0);

    const [name, , options] = cookie.mock.calls[0];
    expect(name).toBe('__Host-token');
    expect(options).toMatchObject({
      sameSite: 'lax',
      secure: true,
      httpOnly: false,
      path: '/',
    });
    // `__Host-` interdit l'attribut Domain.
    expect(options.domain).toBeUndefined();
  });

  describe('ensureCsrfSessionId', () => {
    it('sets a random HttpOnly __Host- cookie when absent, and exposes it to the same request', () => {
      const { req, res, cookie } = createReqRes();
      const id = ensureCsrfSessionId(req, res);

      expect(id).toMatch(/^[0-9a-f]{64}$/);
      expect(cookie).toHaveBeenCalledWith(CSRF_SESSION_COOKIE, id, {
        httpOnly: true,
        sameSite: 'lax',
        secure: true,
        path: '/',
      });
      expect(req.cookies[CSRF_SESSION_COOKIE]).toBe(id);
    });

    it('keeps an existing well-formed identifier', () => {
      const { req, res, cookie } = createReqRes({
        [CSRF_SESSION_COOKIE]: BROWSER_A,
      });
      expect(ensureCsrfSessionId(req, res)).toBe(BROWSER_A);
      expect(cookie).not.toHaveBeenCalled();
    });

    it('replaces a malformed identifier', () => {
      const { req, res } = createReqRes({ [CSRF_SESSION_COOKIE]: 'forged' });
      const id = ensureCsrfSessionId(req, res);
      expect(id).not.toBe('forged');
      expect(id).toMatch(/^[0-9a-f]{64}$/);
    });

    it.each([
      ['text before a valid identifier', `x${BROWSER_A}`],
      ['text after a valid identifier', `${BROWSER_A}x`],
    ])('replaces an identifier with %s', (_label, forged) => {
      const { req, res, cookie } = createReqRes({
        [CSRF_SESSION_COOKIE]: forged,
      });
      expect(ensureCsrfSessionId(req, res)).not.toBe(forged);
      expect(cookie).toHaveBeenCalled();
    });

    it('uses the __Host-csrf-id cookie name', () => {
      expect(CSRF_SESSION_COOKIE).toBe('__Host-csrf-id');
    });

    it('replaces an identifier that is not text, even if it reads as one', () => {
      const { req, res, cookie } = createReqRes({
        [CSRF_SESSION_COOKIE]: [BROWSER_A] as unknown as string,
      });
      expect(ensureCsrfSessionId(req, res)).not.toEqual([BROWSER_A]);
      expect(cookie).toHaveBeenCalled();
    });

    it('creates an identifier for a request without any cookie object', () => {
      const req = {} as Request;
      const res = { cookie: vi.fn() } as unknown as Response;
      const id = ensureCsrfSessionId(req, res);
      expect(id).toMatch(/^[0-9a-f]{64}$/);
      expect(req.cookies).toEqual({ [CSRF_SESSION_COOKIE]: id });
    });

    it('draws a different identifier for each browser', () => {
      const browser1 = createReqRes();
      const browser2 = createReqRes();
      expect(ensureCsrfSessionId(browser1.req, browser1.res)).not.toBe(
        ensureCsrfSessionId(browser2.req, browser2.res),
      );
    });
  });

  describe('protection middleware', () => {
    it('accepts a token presented by the browser it was issued to', () => {
      const { token, tokenCookie } = issueToken(BROWSER_A);
      const error = protect(
        { [CSRF_SESSION_COOKIE]: BROWSER_A, '__Host-token': tokenCookie },
        token,
      );
      expect(error).toBeUndefined();
    });

    it('rejects a token replayed with another browser identifier', () => {
      const { token, tokenCookie } = issueToken(BROWSER_A);
      const error = protect(
        { [CSRF_SESSION_COOKIE]: BROWSER_B, '__Host-token': tokenCookie },
        token,
      );
      expect(error).toBeDefined();
    });

    it('rejects a token when the browser identifier is missing', () => {
      const { token, tokenCookie } = issueToken(BROWSER_A);
      const error = protect({ '__Host-token': tokenCookie }, token);
      expect(error).toBeDefined();
    });
  });
});
