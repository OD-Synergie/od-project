import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import React from 'react';

const navigate = vi.fn();
const handleError = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigate }) }));
vi.mock('@hooks/useError', () => ({ useError: () => ({ handleError }) }));
vi.mock('@api/auth.api', () => ({ getMe: vi.fn(), logoutApi: vi.fn() }));

import { getMe, logoutApi } from '@api/auth.api';
import { AuthProvider } from './AuthProvider';
import { useAuth } from '@hooks/useAuth';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ME_QUERY_KEY } from './AuthProvider';
import { TestQueryProvider } from '../../test/queryClient';

const rejected = { response: { status: 401 } };
const outage = { response: { status: 503 } };

const mockGetMe = getMe as unknown as ReturnType<typeof vi.fn>;
const mockLogout = logoutApi as unknown as ReturnType<typeof vi.fn>;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <TestQueryProvider>
    <AuthProvider>{children}</AuthProvider>
  </TestQueryProvider>
);

beforeEach(() => {
  navigate.mockReset();
  handleError.mockReset();
  mockGetMe.mockReset();
  mockLogout.mockReset();
});

/** Client partagé avec le test, pour lire le cache après coup. */
function withClient() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const ownWrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
  return { client, ownWrapper };
}

describe('AuthProvider', () => {
  it('loads /me silently, kept fresh for 5 minutes', async () => {
    mockGetMe.mockResolvedValue({ id: 'u1' });
    const { client, ownWrapper } = withClient();
    const { result } = renderHook(() => useAuth(), { wrapper: ownWrapper });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    const query = client.getQueryCache().find({ queryKey: ME_QUERY_KEY });
    expect(query?.meta).toEqual({ silent: true });
    expect((query?.options as { staleTime?: number }).staleTime).toBe(
      5 * 60 * 1000,
    );
  });

  it('stores null, not an error, when the server refuses the session', async () => {
    mockGetMe.mockRejectedValue(rejected);
    const { client, ownWrapper } = withClient();
    const { result } = renderHook(() => useAuth(), { wrapper: ownWrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    const query = client.getQueryCache().find({ queryKey: ME_QUERY_KEY });
    expect(query?.state.status).toBe('success');
    expect(query?.state.data).toBeNull();
  });

  it.each([
    ['succeeds', () => mockLogout.mockResolvedValue(undefined)],
    ['fails', () => mockLogout.mockRejectedValue({})],
  ])(
    'empties the whole cache when the logout %s (no data of the previous user)',
    async (_label, arrange) => {
      mockGetMe.mockResolvedValue({ id: 'u1' });
      arrange();
      const { client, ownWrapper } = withClient();
      const { result } = renderHook(() => useAuth(), { wrapper: ownWrapper });
      await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
      client.setQueryData(['admin', 'users'], [{ id: 'other' }]);

      await act(async () => {
        await result.current.logout().catch(() => {});
      });

      expect(client.getQueryData(['admin', 'users'])).toBeUndefined();
    },
  );

  it('exposes the authenticated user when /me resolves', async () => {
    mockGetMe.mockResolvedValue({ id: 'u1', email: 'a@b.c' });
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.user).toEqual({ id: 'u1', email: 'a@b.c' });
  });

  it('reports an outage as unavailable, not as logged out', async () => {
    mockGetMe.mockRejectedValue(outage);
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(result.current.loading).toBe(false);
    expect(result.current.user).toBeNull();

    mockGetMe.mockResolvedValue({ id: 'u1' });
    await act(async () => {
      await result.current.refresh();
    });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.unavailable).toBe(false);
  });

  it('keeps the user when a refresh meets an outage', async () => {
    mockGetMe.mockResolvedValue({ id: 'u1' });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    mockGetMe.mockRejectedValue(outage);
    let refreshed: unknown;
    await act(async () => {
      refreshed = await result.current.refresh();
    });

    expect(refreshed).toEqual({ id: 'u1' });
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.unavailable).toBe(false);
  });

  it('refresh returns null when an outage hides an unknown session', async () => {
    mockGetMe.mockRejectedValue(outage);
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.unavailable).toBe(true));

    let refreshed: unknown = 'unset';
    await act(async () => {
      refreshed = await result.current.refresh();
    });
    expect(refreshed).toBeNull();
  });

  it('treats a refused /me as logged-out (silent)', async () => {
    mockGetMe.mockRejectedValue(rejected);
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.unavailable).toBe(false);
  });

  it('logout success clears the session and navigates home', async () => {
    mockGetMe.mockResolvedValue(null);
    mockLogout.mockResolvedValue(undefined);
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.logout();
    });

    expect(mockLogout).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('logout failure still logs out client-side and surfaces the userMessage', async () => {
    mockGetMe.mockResolvedValue(null);
    mockLogout.mockRejectedValue({ userMessage: 'Echec déconnexion' });
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.logout().catch(() => {});
    });

    expect(handleError).toHaveBeenCalledWith('Echec déconnexion');
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('logout failure with no userMessage falls back to a default message', async () => {
    mockGetMe.mockResolvedValue(null);
    mockLogout.mockRejectedValue({}); // pas de userMessage
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      await result.current.logout().catch(() => {});
    });

    expect(handleError).toHaveBeenCalledWith(
      'Une erreur est survenue lors de la déconnexion',
    );
  });

  it('refresh re-fetches /me and returns the fresh user', async () => {
    mockGetMe.mockResolvedValue({ id: 'fresh' });
    const { result } = renderHook(() => useAuth(), { wrapper });

    let refreshed: unknown;
    await act(async () => {
      refreshed = await result.current.refresh();
    });

    expect(refreshed).toEqual({ id: 'fresh' });
  });

  it('refresh returns null when /me fails during the re-fetch', async () => {
    mockGetMe.mockResolvedValue(null); // mount query
    const { result } = renderHook(() => useAuth(), { wrapper });
    // On laisse la query de montage se résoudre pour éviter la déduplication
    // react-query (sinon le refetch réutilise l'appel en vol du montage).
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockGetMe.mockRejectedValue(rejected); // le refetch échoue
    let refreshed: unknown = 'unset';
    await act(async () => {
      refreshed = await result.current.refresh();
    });

    expect(refreshed).toBeNull();
  });
});
