import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const navigate = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigate }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import { ErrorPage } from './ErrorPage';
import { setFlashError } from '@/lib/flashError';

beforeEach(() => {
  navigate.mockReset();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('ErrorPage', () => {
  it('shows the message stored by the error handler', async () => {
    setFlashError('Quelque chose a cassé');
    render(<ErrorPage />);
    expect(
      await screen.findByText('Quelque chose a cassé'),
    ).toBeInTheDocument();
  });

  it('ignores a message forged in the query string', () => {
    window.history.replaceState(null, '', '/error?message=Appelez le 0800');
    render(<ErrorPage />);
    expect(screen.queryByText('Appelez le 0800')).not.toBeInTheDocument();
    expect(screen.getByText('Une erreur est survenue.')).toBeInTheDocument();
  });

  it('falls back to a default message when none is provided', () => {
    render(<ErrorPage />);
    expect(screen.getByText('Une erreur est survenue.')).toBeInTheDocument();
  });

  it('navigates home on button click', () => {
    render(<ErrorPage />);
    fireEvent.click(
      screen.getByRole('button', { name: /retour à l’accueil/i }),
    );
    expect(navigate).toHaveBeenCalledWith('/home');
  });
});
