import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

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
// On stub LoginForm pour isoler la page.
vi.mock('@components/forms/LoginForm', () => ({
  LoginForm: () => <div data-testid="login-form-stub" />,
}));

import { Login } from './Login';

describe('Login page', () => {
  it('renders the form, the forgot-password and signup links', () => {
    render(<Login />);

    expect(screen.getByTestId('login-form-stub')).toBeInTheDocument();
    expect(screen.getByTestId('forgot-password-link')).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(screen.getByTestId('signup-link')).toHaveAttribute(
      'href',
      '/signup',
    );
  });
});
