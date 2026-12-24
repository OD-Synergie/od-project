import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
vi.mock('@api/auth.api', () => ({ resetPassword: vi.fn() }));

import { resetPassword } from '@api/auth.api';
import { ResetPasswordForm } from './ResetPasswordForm';

const mockResetPassword = resetPassword as unknown as ReturnType<typeof vi.fn>;
const VALID_PWD = 'Password123!';
const TOKEN = 'a'.repeat(64);

beforeEach(() => {
  mockResetPassword.mockReset();
});

async function fillAndSubmit(newPassword: string, confirmPassword: string) {
  const user = userEvent.setup();
  if (newPassword)
    await user.type(
      screen.getByTestId('reset-password-new-input'),
      newPassword,
    );
  if (confirmPassword) {
    await user.type(
      screen.getByTestId('reset-password-confirm-input'),
      confirmPassword,
    );
  }
  await user.click(screen.getByTestId('reset-password-submit-button'));
}

describe('ResetPasswordForm', () => {
  it('shows a validation error and does not call the API on a weak password', async () => {
    render(<ResetPasswordForm token={TOKEN} />);
    await fillAndSubmit('short', 'short');

    expect(screen.getByTestId('reset-password-new-input')).toBeInTheDocument();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });

  it('shows a mismatch error and does not call the API when confirmation differs', async () => {
    render(<ResetPasswordForm token={TOKEN} />);
    await fillAndSubmit(VALID_PWD, 'Different123!');

    expect(screen.getByText(/ne correspondent pas/i)).toBeInTheDocument();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });

  it('resets the password and shows the success state', async () => {
    mockResetPassword.mockResolvedValue({ data: {} });
    render(<ResetPasswordForm token={TOKEN} />);

    await fillAndSubmit(VALID_PWD, VALID_PWD);

    await waitFor(() =>
      expect(mockResetPassword).toHaveBeenCalledWith(TOKEN, VALID_PWD),
    );
    expect(
      await screen.findByTestId('reset-password-success'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('reset-password-login-link')).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('shows the server error message on an invalid/expired token', async () => {
    mockResetPassword.mockRejectedValue({
      userMessage:
        'Ce lien est invalide ou expiré. Demandez un nouveau lien de réinitialisation.',
    });
    render(<ResetPasswordForm token={TOKEN} />);

    await fillAndSubmit(VALID_PWD, VALID_PWD);

    expect(
      await screen.findByTestId('reset-password-error-alert'),
    ).toHaveTextContent('Ce lien est invalide ou expiré');
  });
});
