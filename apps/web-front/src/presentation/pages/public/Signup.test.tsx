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
vi.mock('@components/forms/SignupForm', () => ({
  SignupForm: () => <div data-testid="signup-form-stub" />,
}));

import { Signup } from './Signup';

describe('Signup page', () => {
  it('renders the signup form and a link back to login', () => {
    render(<Signup />);

    expect(screen.getByTestId('signup-form-stub')).toBeInTheDocument();
    expect(screen.getByTestId('login-link')).toHaveAttribute('href', '/login');
  });
});
