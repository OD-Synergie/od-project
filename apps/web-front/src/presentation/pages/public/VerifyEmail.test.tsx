import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Place le fragment de l'URL courante du navigateur de test. */
function setHash(hash: string) {
  window.history.replaceState(null, '', `/verify-email${hash}`);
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
vi.mock('@api/auth.api', () => ({
  verifyEmailCode: vi.fn(),
  resendVerification: vi.fn(),
}));

import { verifyEmailCode, resendVerification } from '@api/auth.api';
import { VerifyEmail } from './VerifyEmail';

const mockVerify = verifyEmailCode as unknown as ReturnType<typeof vi.fn>;
const mockResend = resendVerification as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  setHash('#email=jane%40test.com');
  mockVerify.mockReset();
  mockResend.mockReset();
});

describe('VerifyEmail (code)', () => {
  it('shows the target email and the 5-minute validity', () => {
    render(<VerifyEmail />);

    expect(screen.getByTestId('verify-email-info')).toHaveTextContent(
      'jane@test.com',
    );
    expect(screen.getByTestId('verify-email-info')).toHaveTextContent(
      '5 minutes',
    );
    expect(
      screen.queryByTestId('verify-email-email-input'),
    ).not.toBeInTheDocument();
  });

  it('asks for the email when none is in the URL', () => {
    setHash('');
    render(<VerifyEmail />);

    expect(screen.getByTestId('verify-email-email-input')).toBeInTheDocument();
  });

  it('rejects a malformed code without calling the API', async () => {
    render(<VerifyEmail />);
    const user = userEvent.setup();
    await user.type(screen.getByTestId('verify-email-code-input'), '123');
    await user.click(screen.getByTestId('verify-email-submit-button'));

    expect(await screen.findByTestId('verify-email-error')).toBeInTheDocument();
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('keeps leading zeros, verifies the code and shows the success state', async () => {
    mockVerify.mockResolvedValue({ data: {} });
    render(<VerifyEmail />);
    const user = userEvent.setup();
    await user.type(screen.getByTestId('verify-email-code-input'), '042917');
    await user.click(screen.getByTestId('verify-email-submit-button'));

    expect(
      await screen.findByTestId('verify-email-success'),
    ).toBeInTheDocument();
    expect(mockVerify).toHaveBeenCalledWith('jane@test.com', '042917');
    expect(screen.getByTestId('verify-email-login-link')).toBeInTheDocument();
  });

  it('shows the back userMessage and clears the field when the code is refused', async () => {
    mockVerify.mockRejectedValue({
      userMessage: 'Ce code est invalide ou expiré.',
      errorCode: 'INVALID_VERIFICATION_CODE',
    });
    render(<VerifyEmail />);
    const user = userEvent.setup();
    await user.type(screen.getByTestId('verify-email-code-input'), '000000');
    await user.click(screen.getByTestId('verify-email-submit-button'));

    expect(await screen.findByTestId('verify-email-error')).toHaveTextContent(
      'Ce code est invalide ou expiré.',
    );
    expect(screen.getByTestId('verify-email-code-input')).toHaveValue('');
  });

  it('requests a new code and shows the neutral confirmation', async () => {
    mockResend.mockResolvedValue({ data: {} });
    render(<VerifyEmail />);
    const user = userEvent.setup();
    await user.click(screen.getByTestId('resend-verification-code-button'));

    await waitFor(() =>
      expect(mockResend).toHaveBeenCalledWith('jane@test.com'),
    );
    expect(
      await screen.findByTestId('resend-verification-code-confirmation'),
    ).toBeInTheDocument();
  });

  it('does not claim the code was sent when the resend request fails', async () => {
    mockResend.mockRejectedValue(new Error('Network'));
    render(<VerifyEmail />);
    const user = userEvent.setup();
    await user.click(screen.getByTestId('resend-verification-code-button'));

    expect(await screen.findByTestId('verify-email-error')).toBeInTheDocument();
    expect(
      screen.queryByTestId('resend-verification-code-confirmation'),
    ).not.toBeInTheDocument();
  });
});
