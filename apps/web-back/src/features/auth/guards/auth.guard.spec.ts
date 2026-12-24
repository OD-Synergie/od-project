import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { SessionService } from '@od-project/nest-auth';
import { AuthGuard } from './auth.guard';

describe('AuthGuard (cookie)', () => {
  const verifyAccessToken = vi.fn();
  const guard = new AuthGuard({
    verifyAccessToken,
  } as unknown as SessionService);
  const context = (cookies?: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ headers: {}, cookies }) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    verifyAccessToken.mockReset().mockResolvedValue({ id: 'user-1' });
  });

  it('reads the access token from the __session cookie', async () => {
    await expect(
      guard.canActivate(context({ __session: 'valid-token' })),
    ).resolves.toBe(true);
    expect(verifyAccessToken).toHaveBeenCalledWith('valid-token');
  });

  it.each([
    ['no cookie-parser', undefined],
    ['no cookie', {}],
    ['only the CSRF cookie', { token: 'csrf-value' }],
    ['a parsed JSON cookie', { __session: { a: 1 } }],
  ])('answers 401 with %s', async (_label, cookies) => {
    await expect(guard.canActivate(context(cookies))).rejects.toThrow(
      UnauthorizedException,
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });
});
