import { describe, it, expect, vi } from 'vitest';
import { createQueryClient } from './queryClient';

describe('createQueryClient — retry policy', () => {
  const retry = () => {
    const client = createQueryClient(vi.fn());
    return client.getDefaultOptions().queries!.retry as (
      failureCount: number,
      error: unknown,
    ) => boolean;
  };

  it('retries once on an error without response, even null', () => {
    expect(retry()(0, null)).toBe(true);
    expect(retry()(1, null)).toBe(false);
  });

  it('never retries on a 4xx client error', () => {
    expect(retry()(0, { response: { status: 404 } })).toBe(false);
    expect(retry()(0, { response: { status: 400 } })).toBe(false);
  });

  it('retries at the lower boundary (399, just below the 4xx range)', () => {
    expect(retry()(0, { response: { status: 399 } })).toBe(true);
  });

  it('does not retry at the upper boundary (499, still a 4xx)', () => {
    expect(retry()(0, { response: { status: 499 } })).toBe(false);
  });

  it('retries once on a 5xx / network error', () => {
    const r = retry();
    expect(r(0, { response: { status: 500 } })).toBe(true);
    expect(r(1, { response: { status: 500 } })).toBe(false); // déjà retenté
  });

  it('retries once when there is no response status (network error)', () => {
    const r = retry();
    expect(r(0, new Error('Network Error'))).toBe(true);
    expect(r(1, new Error('Network Error'))).toBe(false);
  });
});

describe('createQueryClient — default options', () => {
  it('sets a 5 minute staleTime on queries', () => {
    const client = createQueryClient(vi.fn());
    expect(client.getDefaultOptions().queries?.staleTime).toBe(5 * 60 * 1000);
  });

  it('disables retry entirely on mutations', () => {
    const client = createQueryClient(vi.fn());
    expect(client.getDefaultOptions().mutations?.retry).toBe(false);
  });
});

describe('createQueryClient — global error routing', () => {
  it('routes a non-silent query error to handleError', () => {
    const handleError = vi.fn();
    const client = createQueryClient(handleError);
    const onError = client.getQueryCache().config.onError!;

    onError(new Error('boom'), { meta: undefined } as never);

    expect(handleError).toHaveBeenCalledWith('boom');
  });

  it('skips handleError for a silent query', () => {
    const handleError = vi.fn();
    const client = createQueryClient(handleError);
    const onError = client.getQueryCache().config.onError!;

    onError(new Error('boom'), { meta: { silent: true } } as never);

    expect(handleError).not.toHaveBeenCalled();
  });

  it('routes a mutation error to handleError when no local onError exists', () => {
    const handleError = vi.fn();
    const client = createQueryClient(handleError);
    // Cast agnostique legacy/modern : react-query 5.100.6 type ce onError avec
    // 4 args (build legacy, résolu par Vite) ou 5 (build modern, résolu par Next).
    const onError = client.getMutationCache().config.onError! as (
      ...args: unknown[]
    ) => unknown;

    onError(new Error('mut'), undefined, undefined, { options: {} } as never);

    expect(handleError).toHaveBeenCalledWith('mut');
  });

  it('defers to a mutation-local onError (skips the global handler)', () => {
    const handleError = vi.fn();
    const client = createQueryClient(handleError);
    // Cast agnostique legacy/modern : react-query 5.100.6 type ce onError avec
    // 4 args (build legacy, résolu par Vite) ou 5 (build modern, résolu par Next).
    const onError = client.getMutationCache().config.onError! as (
      ...args: unknown[]
    ) => unknown;

    onError(new Error('mut'), undefined, undefined, {
      options: { onError: vi.fn() },
    } as never);

    expect(handleError).not.toHaveBeenCalled();
  });
});
