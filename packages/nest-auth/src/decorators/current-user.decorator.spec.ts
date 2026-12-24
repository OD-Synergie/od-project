import { describe, it, expect } from 'vitest';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { ExecutionContext } from '@nestjs/common';
import { CurrentUser } from './current-user.decorator';

/**
 * Les param-decorators NestJS exposent leur factory via les metadata de route.
 * On l'extrait pour tester directement la logique d'extraction.
 */
function getParamDecoratorFactory(decorator: () => ParameterDecorator) {
  class Probe {
    handler(@decorator() _user: unknown) {}
  }
  const meta = Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    Probe,
    'handler',
  ) as Record<
    string,
    { factory: (data: unknown, ctx: ExecutionContext) => unknown }
  >;
  return meta[Object.keys(meta)[0]].factory;
}

describe('CurrentUser decorator', () => {
  const factory = getParamDecoratorFactory(CurrentUser as never);

  it('returns the user attached to the request', () => {
    const user = { id: 'user-1', email: 'bob@example.com' };
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext;

    expect(factory(undefined, ctx)).toBe(user);
  });

  it('returns undefined when no user is attached (guard absent)', () => {
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({}) }),
    } as unknown as ExecutionContext;

    expect(factory(undefined, ctx)).toBeUndefined();
  });
});
