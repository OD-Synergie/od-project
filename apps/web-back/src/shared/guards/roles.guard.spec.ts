import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard, Roles } from './roles.guard';
import { Role } from '@od-project/nest-users';
import { TotpEnrollmentRequiredException } from '@od-project/nest-two-factor';

/** Administrateur qui a activé son application d'authentification. */
const totpAdmin = { role: Role.ADMIN, twoFactorMethod: 'TOTP' };

function createContext(user: unknown): ExecutionContext {
  return {
    getHandler: () => 'handler',
    getClass: () => 'class',
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: Reflector;
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = { get: vi.fn() } as unknown as Reflector;
    guard = new RolesGuard(reflector);
  });

  it('allows access when no roles are required', () => {
    vi.mocked(reflector.get).mockReturnValue(undefined);
    expect(guard.canActivate(createContext({ role: Role.USER }))).toBe(true);
  });

  it('falls back to class-level roles when handler has none', () => {
    vi.mocked(reflector.get)
      .mockReturnValueOnce(undefined) // handler
      .mockReturnValueOnce([Role.ADMIN]); // class
    expect(guard.canActivate(createContext(totpAdmin))).toBe(true);
  });

  it('grants access when the user has a required role', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.ADMIN]);
    expect(guard.canActivate(createContext(totpAdmin))).toBe(true);
  });

  it('denies access when the user lacks the required role', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.ADMIN]);
    expect(guard.canActivate(createContext({ role: Role.USER }))).toBe(false);
  });

  it('denies access when there is no user', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.ADMIN]);
    expect(guard.canActivate(createContext(undefined))).toBe(false);
  });

  it('denies access when the user has no role', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.ADMIN]);
    expect(guard.canActivate(createContext({ id: 'x' }))).toBe(false);
  });

  it('asks an admin without an authenticator app to enroll one first', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.ADMIN]);
    expect(() =>
      guard.canActivate(
        createContext({ role: Role.ADMIN, twoFactorMethod: 'EMAIL' }),
      ),
    ).toThrow(TotpEnrollmentRequiredException);
  });

  it('does not ask a user for an authenticator app on a shared route', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.ADMIN, Role.USER]);
    expect(
      guard.canActivate(
        createContext({ role: Role.USER, twoFactorMethod: 'EMAIL' }),
      ),
    ).toBe(true);
  });

  it('does not ask an admin for an authenticator app on a route open to users only', () => {
    vi.mocked(reflector.get).mockReturnValue([Role.USER]);
    expect(
      guard.canActivate(
        createContext({ role: Role.ADMIN, twoFactorMethod: 'EMAIL' }),
      ),
    ).toBe(false);
  });
});

describe('Roles decorator', () => {
  it('attaches the roles metadata', () => {
    class Probe {
      @Roles(Role.ADMIN, Role.USER)
      method() {}
    }
    const roles = Reflect.getMetadata('roles', Probe.prototype.method);
    expect(roles).toEqual([Role.ADMIN, Role.USER]);
  });
});

// Tests avec le VRAI Reflector + décorateur @Roles : valident le câblage réel
// (clé de metadata 'roles', priorité handler `||` classe) — pas un mock.
describe('RolesGuard with the real Reflector + @Roles wiring', () => {
  function ctxFor(handler: unknown, klass: unknown, role: Role) {
    return {
      getHandler: () => handler,
      getClass: () => klass,
      switchToHttp: () => ({
        getRequest: () => ({ user: { role, twoFactorMethod: 'TOTP' } }),
      }),
    } as unknown as ExecutionContext;
  }

  it('reads handler-level @Roles through the real "roles" key', () => {
    class Probe {
      @Roles(Role.ADMIN)
      handler() {}
    }
    const guard = new RolesGuard(new Reflector());

    // ADMIN requis (lu sur le handler) : USER refusé, ADMIN autorisé.
    expect(
      guard.canActivate(ctxFor(Probe.prototype.handler, Probe, Role.USER)),
    ).toBe(false);
    expect(
      guard.canActivate(ctxFor(Probe.prototype.handler, Probe, Role.ADMIN)),
    ).toBe(true);
  });

  it('falls back to class-level @Roles through the real "roles" key', () => {
    @Roles(Role.ADMIN)
    class Probe {
      handler() {}
    }
    const guard = new RolesGuard(new Reflector());

    expect(
      guard.canActivate(ctxFor(Probe.prototype.handler, Probe, Role.USER)),
    ).toBe(false);
    expect(
      guard.canActivate(ctxFor(Probe.prototype.handler, Probe, Role.ADMIN)),
    ).toBe(true);
  });
});
