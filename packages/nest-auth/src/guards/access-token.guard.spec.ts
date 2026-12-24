import { describe, expect, it, vi } from 'vitest';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { SessionService } from '../services/session.service';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from './access-token.guard';

class HeaderGuard extends AccessTokenGuard {
  protected extractToken(req: AuthenticatedRequest): string | null {
    return (req.headers['x-token'] as string | undefined) ?? null;
  }
}

describe('AccessTokenGuard', () => {
  const verifyAccessToken = vi.fn();
  const guard = new HeaderGuard({
    verifyAccessToken,
  } as unknown as SessionService);
  const context = (req: AuthenticatedRequest) =>
    ({
      switchToHttp: () => ({ getRequest: () => req }),
    }) as unknown as ExecutionContext;

  it('attaches the account of a valid token to the request', async () => {
    const user = { id: 'user-1' };
    verifyAccessToken.mockResolvedValueOnce(user);
    const req: AuthenticatedRequest = { headers: { 'x-token': 'abc' } };

    await expect(guard.canActivate(context(req))).resolves.toBe(true);

    expect(verifyAccessToken).toHaveBeenCalledWith('abc');
    expect(req.user).toBe(user);
  });

  it('refuses a request without a token, without any lookup', async () => {
    verifyAccessToken.mockClear();
    await expect(guard.canActivate(context({ headers: {} }))).rejects.toThrow(
      new UnauthorizedException('No auth token'),
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it.each([
    ['a refused token (401)', new UnauthorizedException('Session revoked')],
    ['an outage (5xx, never a 401)', new Error('database unreachable')],
  ])('lets %s through unchanged', async (_label, error) => {
    verifyAccessToken.mockRejectedValueOnce(error);
    const req = { headers: { 'x-token': 'abc' } };
    await expect(guard.canActivate(context(req))).rejects.toBe(error);
  });
});
