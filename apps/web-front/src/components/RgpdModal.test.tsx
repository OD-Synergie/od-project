import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const authState: {
  user: { role: unknown; userInfos?: { rgpdConsent: boolean } } | null;
  isAuthenticated: boolean;
  refresh: ReturnType<typeof vi.fn>;
} = { user: null, isAuthenticated: false, refresh: vi.fn() };

vi.mock('@hooks/useAuth', () => ({ useAuth: () => authState }));
vi.mock('@api/users.api', () => ({ updateRgpdConsent: vi.fn() }));

import { updateRgpdConsent } from '@api/users.api';
import RgpdModal from './RgpdModal';
import { Role } from '@typings/auth';

const mockUpdate = updateRgpdConsent as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  mockUpdate.mockReset();
  authState.refresh = vi.fn().mockResolvedValue(null);
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

function renderModal() {
  return render(<RgpdModal />);
}

describe('RgpdModal — stays closed', () => {
  it('renders nothing when the user is not authenticated', () => {
    authState.isAuthenticated = false;
    authState.user = null;
    renderModal();
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByText(/cookies techniques/i)).not.toBeInTheDocument();
  });

  it('renders nothing for an admin', () => {
    authState.isAuthenticated = true;
    authState.user = { role: Role.ADMIN };
    renderModal();
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByText(/cookies techniques/i)).not.toBeInTheDocument();
  });

  it('renders nothing for a user who already consented', () => {
    authState.isAuthenticated = true;
    authState.user = { role: Role.USER, userInfos: { rgpdConsent: true } };
    renderModal();
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByText(/cookies techniques/i)).not.toBeInTheDocument();
  });
});

describe('RgpdModal — opens for an unconsented user', () => {
  beforeEach(() => {
    authState.isAuthenticated = true;
    authState.user = { role: Role.USER, userInfos: { rgpdConsent: false } };
  });

  it('appears after the 500ms delay', () => {
    renderModal();
    expect(screen.queryByText(/cookies techniques/i)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByText(/cookies techniques/i)).toBeInTheDocument();
  });

  it('also opens for a user with no userInfos at all', () => {
    authState.user = { role: Role.USER }; // userInfos undefined → considéré non-consenti
    renderModal();
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByText(/cookies techniques/i)).toBeInTheDocument();
  });

  it('records the consent and refreshes on accept', async () => {
    mockUpdate.mockResolvedValue(undefined);
    renderModal();
    act(() => vi.advanceTimersByTime(500));

    // act(async) flushe les microtasks (waitFor poll via setTimeout, faké ici).
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /j'ai compris/i }));
    });
    await act(async () => {}); // flush le refresh() chaîné

    expect(mockUpdate).toHaveBeenCalledWith(true);
    expect(authState.refresh).toHaveBeenCalled();
  });

  it('logs an error when persisting the consent fails', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockUpdate.mockRejectedValue(new Error('network'));
    renderModal();
    act(() => vi.advanceTimersByTime(500));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /j'ai compris/i }));
    });
    await act(async () => {});

    expect(consoleError).toHaveBeenCalledWith(
      'Erreur lors de la mise à jour du consentement RGPD',
      expect.any(Error),
    );
    consoleError.mockRestore();
  });
});
