import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';

vi.mock('@api/csrf.api', () => ({ fetchCsrfToken: vi.fn() }));

import { fetchCsrfToken } from '@api/csrf.api';
import { useAppInitialization } from './useAppInitialization';

const mockFetch = fetchCsrfToken as unknown as ReturnType<typeof vi.fn>;

function Probe() {
  useAppInitialization();
  return null;
}

// mockReset() ici plutôt qu'en beforeEach : sous Vitest 4, resetter le mock
// AVANT que le test ne lui configure une implémentation rejetée fait perdre
// à Vitest le suivi du `.catch()` attaché dans l'effet, et le test échoue en
// "unhandled rejection" alors que l'erreur est bien gérée par le hook — quirk
// confirmé en isolant le repro (beforeEach+mockReset seul suffit à le
// déclencher, sans lien avec waitFor/act/le composant). Même garantie
// d'isolation entre tests, juste déclenchée à la fin plutôt qu'au début.
afterEach(() => {
  mockFetch.mockReset();
  vi.restoreAllMocks();
});

describe('useAppInitialization', () => {
  it('fetches the CSRF token once on mount', () => {
    mockFetch.mockResolvedValue('token');
    render(<Probe />);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('logs an error when CSRF initialization fails (without throwing)', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mockFetch.mockRejectedValue(new Error('network'));

    render(<Probe />);

    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        'Failed to initialize CSRF token:',
        expect.any(Error),
      ),
    );
  });
});
