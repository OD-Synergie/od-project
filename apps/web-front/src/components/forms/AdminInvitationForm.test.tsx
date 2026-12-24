import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@api/auth.api', () => ({
  verifyAdminInvitationCode: vi.fn(),
  resendAdminInvitationCode: vi.fn(),
  resetPassword: vi.fn(),
}));

import {
  resendAdminInvitationCode,
  verifyAdminInvitationCode,
} from '@api/auth.api';
import { AdminInvitationForm } from './AdminInvitationForm';

const mockVerify = vi.mocked(verifyAdminInvitationCode);
const mockResend = vi.mocked(resendAdminInvitationCode);

async function submitCode(code: string) {
  const user = userEvent.setup();
  await user.type(screen.getByTestId('admin-invitation-code-input'), code);
  await user.click(screen.getByTestId('admin-invitation-submit-button'));
}

describe('AdminInvitationForm', () => {
  beforeEach(() => vi.resetAllMocks());

  it('asks for the password right after a valid code', async () => {
    mockVerify.mockResolvedValue('a'.repeat(64));
    render(<AdminInvitationForm email="ada@example.com" />);

    await submitCode('123456');

    expect(mockVerify).toHaveBeenCalledWith('ada@example.com', '123456');
    expect(
      await screen.findByTestId('reset-password-form'),
    ).toBeInTheDocument();
  });

  it('keeps the code step when the code is refused', async () => {
    mockVerify.mockRejectedValue(new Error('refused'));
    render(<AdminInvitationForm email="ada@example.com" />);

    await submitCode('123456');

    expect(
      await screen.findByTestId('admin-invitation-error'),
    ).toHaveTextContent('Code invalide ou expiré');
    expect(screen.queryByTestId('reset-password-form')).not.toBeInTheDocument();
  });

  it('does not call the API for an incomplete code', async () => {
    render(<AdminInvitationForm email="ada@example.com" />);

    await submitCode('123');

    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('requests a new code', async () => {
    render(<AdminInvitationForm email="ada@example.com" />);

    await userEvent.click(screen.getByTestId('admin-invitation-resend-button'));

    expect(mockResend).toHaveBeenCalledWith('ada@example.com');
    expect(
      await screen.findByTestId('admin-invitation-info'),
    ).toBeInTheDocument();
  });
});
