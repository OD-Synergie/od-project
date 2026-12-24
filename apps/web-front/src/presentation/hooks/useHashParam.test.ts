import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHashParam } from './useHashParam';

function setHash(hash: string) {
  window.history.replaceState(null, '', `/page${hash}`);
}

describe('useHashParam', () => {
  afterEach(() => setHash(''));

  it('reads a parameter from the URL fragment, decoded', () => {
    setHash('#email=alice%40example.com&other=1');
    const { result } = renderHook(() => useHashParam('email'));
    expect(result.current).toBe('alice@example.com');
  });

  it('returns null when the parameter is absent', () => {
    setHash('#other=1');
    const { result } = renderHook(() => useHashParam('email'));
    expect(result.current).toBeNull();
  });

  it('ignores the query string: only the fragment counts', () => {
    window.history.replaceState(null, '', '/page?email=leak%40example.com');
    const { result } = renderHook(() => useHashParam('email'));
    expect(result.current).toBeNull();
  });

  it('stops listening to the fragment on unmount', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useHashParam('token'));
    const listener = add.mock.calls.find(([type]) => type === 'hashchange')![1];

    unmount();

    expect(remove).toHaveBeenCalledWith('hashchange', listener);
    add.mockRestore();
    remove.mockRestore();
  });

  it('reads the new parameter when its name changes', () => {
    setHash('#a=1&b=2');
    const { result, rerender } = renderHook(({ name }) => useHashParam(name), {
      initialProps: { name: 'a' },
    });
    expect(result.current).toBe('1');

    rerender({ name: 'b' });
    expect(result.current).toBe('2');
  });

  it('follows later changes of the fragment', () => {
    setHash('#token=first');
    const { result } = renderHook(() => useHashParam('token'));
    expect(result.current).toBe('first');

    act(() => {
      setHash('#token=second');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current).toBe('second');
  });
});
