import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { lastValueFrom, Observable, throwError, timer, map } from 'rxjs';
import {
  ANTI_ENUMERATION_MIN_MS,
  EqualizedResponseTime,
  MinDurationInterceptor,
} from './min-duration.interceptor';

const context = {} as ExecutionContext;
const handlerOf = (source: Observable<unknown>): CallHandler => ({
  handle: () => source,
});

/** Résout la réponse en avançant l'horloge simulée ; renvoie aussi le temps écoulé. */
async function settle(
  result: Promise<unknown>,
): Promise<{ value?: unknown; error?: unknown; elapsed: number }> {
  const start = Date.now();
  const outcome: Promise<{ value?: unknown; error?: unknown }> = result.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.runAllTimersAsync();
  return { ...(await outcome), elapsed: Date.now() - start };
}

describe('MinDurationInterceptor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('holds a fast success until the minimum duration', async () => {
    const interceptor = new MinDurationInterceptor(300);
    const result = lastValueFrom(
      interceptor.intercept(
        context,
        handlerOf(timer(10).pipe(map(() => 'ok'))),
      ),
    );

    const { value, elapsed } = await settle(result);

    expect(value).toBe('ok');
    expect(elapsed).toBe(300);
  });

  it('holds a fast error just as long, and rethrows the same error', async () => {
    const interceptor = new MinDurationInterceptor(300);
    const failure = new Error('unknown email');
    const result = lastValueFrom(
      interceptor.intercept(context, handlerOf(throwError(() => failure))),
    );

    const { error, elapsed } = await settle(result);

    expect(error).toBe(failure);
    expect(elapsed).toBe(300);
  });

  it('adds no delay when the handler is already slower than the minimum', async () => {
    const interceptor = new MinDurationInterceptor(300);
    const result = lastValueFrom(
      interceptor.intercept(
        context,
        handlerOf(timer(450).pipe(map(() => 'ok'))),
      ),
    );

    const { elapsed } = await settle(result);

    expect(elapsed).toBe(450);
  });

  it('uses a floor that covers an Argon2 check plus a transaction', () => {
    expect(ANTI_ENUMERATION_MIN_MS).toBe(300);
  });

  it('EqualizedResponseTime puts the interceptor on the route', () => {
    class Routes {
      @EqualizedResponseTime()
      forgotPassword() {}
    }

    const interceptors = Reflect.getMetadata(
      INTERCEPTORS_METADATA,
      Routes.prototype.forgotPassword,
    ) as unknown[];
    expect(interceptors).toEqual([expect.any(MinDurationInterceptor)]);
  });
});
