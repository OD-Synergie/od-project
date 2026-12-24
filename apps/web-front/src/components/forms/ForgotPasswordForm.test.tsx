import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@api/auth.api', () => ({ forgotPassword: vi.fn() }));

import { forgotPassword } from '@api/auth.api';
import { ForgotPasswordForm } from './ForgotPasswordForm';

const mockForgotPassword = forgotPassword as unknown as ReturnType<
  typeof vi.fn
>;

beforeEach(() => {
  mockForgotPassword.mockReset();
});

async function fillAndSubmit(email: string) {
  const user = userEvent.setup();
  if (email)
    await user.type(screen.getByTestId('forgot-password-email-input'), email);
  await user.click(screen.getByTestId('forgot-password-submit-button'));
}

describe('ForgotPasswordForm', () => {
  it('shows a validation error and does not call the API on an invalid email', async () => {
    render(<ForgotPasswordForm />);
    await fillAndSubmit('not-an-email');

    expect(screen.getByText(/format d'email invalide/i)).toBeInTheDocument();
    expect(mockForgotPassword).not.toHaveBeenCalled();
  });

  it('shows the same confirmation whether or not the API call succeeds (anti-enumeration)', async () => {
    mockForgotPassword.mockResolvedValue({ data: {} });
    render(<ForgotPasswordForm />);

    await fillAndSubmit('user@example.com');

    await waitFor(() =>
      expect(mockForgotPassword).toHaveBeenCalledWith('user@example.com'),
    );
    expect(
      await screen.findByTestId('forgot-password-confirmation'),
    ).toBeInTheDocument();
  });

  it('still shows the confirmation when the API call rejects', async () => {
    mockForgotPassword.mockRejectedValue(new Error('network error'));
    render(<ForgotPasswordForm />);

    await fillAndSubmit('user@example.com');

    expect(
      await screen.findByTestId('forgot-password-confirmation'),
    ).toBeInTheDocument();
  });
});
