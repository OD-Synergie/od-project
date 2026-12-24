import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { renderHook, act } from '@testing-library/react';
import { useMediaQuery, useIsDesktop, useIsTablet } from './useMediaQuery';

/**
 * jsdom n'implémente pas matchMedia : on fournit un mock contrôlable qui mémorise
 * le listener `change` pour pouvoir simuler un changement de viewport.
 */
function stubMatchMedia(initialMatches: boolean) {
  let listener: ((e: { matches: boolean }) => void) | undefined;
  const mql = {
    matches: initialMatches,
    media: '',
    addEventListener: vi.fn(
      (_: string, l: (e: { matches: boolean }) => void) => {
        listener = l;
      },
    ),
    removeEventListener: vi.fn(),
  };
  window.matchMedia = vi.fn(() => mql) as unknown as typeof window.matchMedia;
  return {
    matchMediaMock: window.matchMedia as unknown as ReturnType<typeof vi.fn>,
    fireChange: (matches: boolean) => {
      mql.matches = matches;
      listener?.({ matches });
    },
    removeSpy: mql.removeEventListener,
    addSpy: mql.addEventListener,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useMediaQuery', () => {
  it('returns the initial matchMedia state', () => {
    stubMatchMedia(true);
    const { result } = renderHook(() => useMediaQuery('(min-width: 600px)'));
    expect(result.current).toBe(true);
  });

  it('updates when the media query changes', () => {
    const { fireChange } = stubMatchMedia(false);
    const { result } = renderHook(() => useMediaQuery('(min-width: 600px)'));

    expect(result.current).toBe(false);
    act(() => fireChange(true));
    expect(result.current).toBe(true);
  });

  it('listens to the change event, and removes that same listener on unmount', () => {
    const { addSpy, removeSpy } = stubMatchMedia(false);
    const { unmount } = renderHook(() => useMediaQuery('(min-width: 600px)'));
    expect(addSpy).toHaveBeenCalledWith('change', expect.any(Function));
    const listener = addSpy.mock.calls[0]![1];
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('change', listener);
  });

  it('renders false on the server, where matchMedia does not exist (mobile first)', () => {
    stubMatchMedia(true);
    const Probe = () => String(useMediaQuery('(min-width: 600px)'));
    expect(renderToString(createElement(Probe))).toBe('false');
  });

  it('re-subscribes when the query string changes (effect deps)', () => {
    const { matchMediaMock, addSpy } = stubMatchMedia(false);
    const { rerender } = renderHook(({ q }) => useMediaQuery(q), {
      initialProps: { q: '(min-width: 600px)' },
    });

    addSpy.mockClear();
    rerender({ q: '(min-width: 900px)' });

    expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 900px)');
    expect(addSpy).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('useIsDesktop / useIsTablet', () => {
  it('useIsDesktop queries the lg breakpoint (1024px)', () => {
    const { matchMediaMock } = stubMatchMedia(true);
    renderHook(() => useIsDesktop());
    expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 1024px)');
  });

  it('useIsTablet queries the md breakpoint (768px)', () => {
    const { matchMediaMock } = stubMatchMedia(false);
    renderHook(() => useIsTablet());
    expect(matchMediaMock).toHaveBeenCalledWith('(min-width: 768px)');
  });
});
