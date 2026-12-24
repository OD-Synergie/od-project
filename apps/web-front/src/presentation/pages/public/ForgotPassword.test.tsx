import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';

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
// On stub ForgotPasswordForm pour isoler la page.
vi.mock('@components/forms/ForgotPasswordForm', () => ({
  ForgotPasswordForm: () => <div data-testid="forgot-password-form-stub" />,
}));

import { ForgotPassword } from './ForgotPassword';

describe('ForgotPassword page', () => {
  it('renders the form and a link back to login', () => {
    render(<ForgotPassword />);

    expect(screen.getByTestId('forgot-password-form-stub')).toBeInTheDocument();
    expect(screen.getByTestId('back-to-login-link')).toHaveAttribute(
      'href',
      '/login',
    );
  });
});
