import { describe, it, expect } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { SuperAdminGuard } from './super-admin.guard';
import { SuperAdminRequiredException } from '@features/admin/admin.exceptions';

const contextFor = (user: unknown): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('SuperAdminGuard', () => {
  const guard = new SuperAdminGuard();

  it('lets a super admin through', () => {
    expect(guard.canActivate(contextFor({ isSuperAdmin: true }))).toBe(true);
  });

  it('refuses an admin who is not a super admin', () => {
    expect(() =>
      guard.canActivate(contextFor({ isSuperAdmin: false })),
    ).toThrow(SuperAdminRequiredException);
  });

  it('refuses a request without a user', () => {
    expect(() => guard.canActivate(contextFor(undefined))).toThrow(
      SuperAdminRequiredException,
    );
  });
});
