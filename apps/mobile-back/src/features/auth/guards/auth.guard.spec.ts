import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { SessionService } from '@od-project/nest-auth';
import { AuthGuard } from './auth.guard';

describe('AuthGuard (Bearer)', () => {
  const verifyAccessToken = vi.fn();
  const guard = new AuthGuard({
    verifyAccessToken,
  } as unknown as SessionService);
  const context = (headers: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ headers }) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    verifyAccessToken.mockReset().mockResolvedValue({ id: 'user-1' });
  });

  it.each(['Bearer valid-token', 'bearer valid-token', 'Bearer valid-token '])(
    'reads the access token from %j',
    async (authorization) => {
      await expect(guard.canActivate(context({ authorization }))).resolves.toBe(
        true,
      );
      expect(verifyAccessToken).toHaveBeenCalledWith('valid-token');
    },
  );

  it.each([
    ['no header', undefined],
    ['another scheme', 'Basic abc123'],
    ['text before the scheme', 'xBearer abc123'],
    ['a line break in the value', 'Bearer abc123\nextra'],
    ['an empty value', 'Bearer '],
    ['a blank value', 'Bearer    '],
    ['a repeated header', ['Bearer x', 'Bearer y']],
  ])('answers 401 with %s', async (_label, authorization) => {
    await expect(guard.canActivate(context({ authorization }))).rejects.toThrow(
      UnauthorizedException,
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });
});
