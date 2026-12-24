import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

/** Place l'URL courante du navigateur de test (fragment et/ou query). */
function setUrl(suffix: string) {
  window.history.replaceState(null, '', `/reset-password${suffix}`);
}

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// On stub ResetPasswordForm pour isoler la page (et capturer le token transmis).
vi.mock('@components/forms/ResetPasswordForm', () => ({
  ResetPasswordForm: ({ token }: { token: string }) => (
    <div data-testid="reset-password-form-stub" data-token={token} />
  ),
}));

import { ResetPassword } from './ResetPassword';

beforeEach(() => {
  setUrl('');
});

describe('ResetPassword page', () => {
  it('shows the missing-token state and a link to request a new one', () => {
    render(<ResetPassword />);

    expect(screen.getByTestId('reset-password-missing')).toBeInTheDocument();
    expect(screen.getByTestId('request-new-link')).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(
      screen.queryByTestId('reset-password-form-stub'),
    ).not.toBeInTheDocument();
  });

  it('forwards the token from the URL fragment to the form', () => {
    setUrl('#token=abc123');
    render(<ResetPassword />);

    expect(screen.getByTestId('reset-password-form-stub')).toHaveAttribute(
      'data-token',
      'abc123',
    );
    expect(
      screen.queryByTestId('reset-password-missing'),
    ).not.toBeInTheDocument();
  });

  it('ignores a token passed in the query string (would leak into server logs)', () => {
    setUrl('?token=abc123');
    render(<ResetPassword />);

    expect(screen.getByTestId('reset-password-missing')).toBeInTheDocument();
    expect(
      screen.queryByTestId('reset-password-form-stub'),
    ).not.toBeInTheDocument();
  });
});
