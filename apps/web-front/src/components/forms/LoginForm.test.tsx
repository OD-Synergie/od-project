import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const navigate = vi.fn();
const refresh = vi.fn();
const handleError = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigate }) }));
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ refresh }) }));
vi.mock('@hooks/useError', () => ({ useError: () => ({ handleError }) }));
vi.mock('@api/auth.api', () => ({
  signin: vi.fn(),
  loginWithCode: vi.fn(),
  resendLoginCode: vi.fn(),
  verifyTwoFactor: vi.fn(),
  resendTwoFactor: vi.fn(),
}));

import {
  signin,
  loginWithCode,
  resendLoginCode,
  verifyTwoFactor,
} from '@api/auth.api';
import { LoginForm } from './LoginForm';
import { Role } from '@typings/auth';

const mockSignin = signin as unknown as ReturnType<typeof vi.fn>;
const mockLoginWithCode = loginWithCode as unknown as ReturnType<typeof vi.fn>;
const mockResendLoginCode = resendLoginCode as unknown as ReturnType<
  typeof vi.fn
>;
const mockVerifyTwoFactor = verifyTwoFactor as unknown as ReturnType<
  typeof vi.fn
>;
const VALID_PWD = 'Password123!';

beforeEach(() => {
  navigate.mockReset();
  refresh.mockReset();
  handleError.mockReset();
  mockSignin.mockReset();
  mockLoginWithCode.mockReset();
  mockResendLoginCode.mockReset();
  mockVerifyTwoFactor.mockReset();
});

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  if (email) await user.type(screen.getByTestId('login-email-input'), email);
  if (password)
    await user.type(screen.getByTestId('login-password-input'), password);
  await user.click(screen.getByTestId('login-submit-button'));
}

describe('LoginForm', () => {
  it('shows validation errors and does not call the API on invalid input', async () => {
    render(<LoginForm />);
    await fillAndSubmit('not-an-email', 'short');

    expect(screen.getByText(/format d'email invalide/i)).toBeInTheDocument();
    expect(mockSignin).not.toHaveBeenCalled();
  });

  it('signs in and redirects an ADMIN to /admin', async () => {
    mockSignin.mockResolvedValue({ data: {} });
    refresh.mockResolvedValue({ role: Role.ADMIN });
    render(<LoginForm />);

    await fillAndSubmit('admin@example.com', VALID_PWD);

    await waitFor(() =>
      expect(mockSignin).toHaveBeenCalledWith({
        email: 'admin@example.com',
        password: VALID_PWD,
      }),
    );
    expect(navigate).toHaveBeenCalledWith('/admin');
  });

  it('redirects a regular USER to /home', async () => {
    mockSignin.mockResolvedValue({ data: {} });
    refresh.mockResolvedValue({ role: Role.USER });
    render(<LoginForm />);

    await fillAndSubmit('user@example.com', VALID_PWD);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/home'));
  });

  it('routes to the error handler when the session cannot be loaded after sign-in', async () => {
    mockSignin.mockResolvedValue({ data: {} });
    refresh.mockResolvedValue(null);
    render(<LoginForm />);

    await fillAndSubmit('user@example.com', VALID_PWD);

    await waitFor(() =>
      expect(handleError).toHaveBeenCalledWith('Erreur lors de la connexion'),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the server error message on a failed sign-in', async () => {
    mockSignin.mockRejectedValue({ userMessage: 'Identifiants invalides' });
    render(<LoginForm />);

    await fillAndSubmit('user@example.com', VALID_PWD);

    expect(await screen.findByTestId('login-error-alert')).toHaveTextContent(
      'Identifiants invalides',
    );
    // Pas un cas "email non vérifié" → pas de bloc de renvoi
    expect(
      screen.queryByTestId('email-not-verified-block'),
    ).not.toBeInTheDocument();
  });

  it('does not reveal the resend block from userMessage text alone, without the errorCode', async () => {
    // Régression : la discrimination doit reposer sur errorCode, jamais sur le
    // texte de userMessage (même si le texte ressemble au cas email-non-vérifié).
    mockSignin.mockRejectedValue({
      userMessage: 'Votre email n’est pas vérifié',
    });
    render(<LoginForm />);

    await fillAndSubmit('user@example.com', VALID_PWD);

    expect(await screen.findByTestId('login-error-alert')).toBeInTheDocument();
    expect(
      screen.queryByTestId('email-not-verified-block'),
    ).not.toBeInTheDocument();
  });

  it('reveals the verification block with a link to the code page for an unverified email', async () => {
    mockSignin.mockRejectedValue({
      userMessage: 'Votre email n’est pas vérifié',
      errorCode: 'EMAIL_NOT_VERIFIED',
    });
    render(<LoginForm initialEmail="user@example.com" />);

    const user = userEvent.setup();
    await user.type(screen.getByTestId('login-password-input'), VALID_PWD);
    await user.click(screen.getByTestId('login-submit-button'));

    const link = await screen.findByTestId('email-not-verified-verify-link');
    expect(link).toHaveAttribute(
      'href',
      '/verify-email#email=user%40example.com',
    );
  });

  it('switches to the recovery code form on LOGIN_RECOVERY_REQUIRED and does not show the email-not-verified block', async () => {
    mockSignin.mockRejectedValue({
      userMessage: 'Compte temporairement bloqué…',
      errorCode: 'LOGIN_RECOVERY_REQUIRED',
    });
    render(<LoginForm />);

    await fillAndSubmit('user@example.com', VALID_PWD);

    expect(
      await screen.findByTestId('login-recovery-required-alert'),
    ).toHaveTextContent('Compte temporairement bloqué');
    expect(screen.getByTestId('login-recovery-code-form')).toBeInTheDocument();
    expect(
      screen.queryByTestId('email-not-verified-block'),
    ).not.toBeInTheDocument();
  });

  it('logs in with a valid recovery code and redirects like a normal login', async () => {
    mockSignin.mockRejectedValue({ errorCode: 'LOGIN_RECOVERY_REQUIRED' });
    mockLoginWithCode.mockResolvedValue({ data: {} });
    refresh.mockResolvedValue({ role: Role.USER });
    render(<LoginForm initialEmail="user@example.com" />);

    const user = userEvent.setup();
    await user.type(screen.getByTestId('login-password-input'), VALID_PWD);
    await user.click(screen.getByTestId('login-submit-button'));

    await user.type(
      await screen.findByTestId('login-recovery-code-input'),
      '123456',
    );
    await user.click(screen.getByTestId('login-recovery-code-submit-button'));

    await waitFor(() =>
      expect(mockLoginWithCode).toHaveBeenCalledWith(
        'user@example.com',
        '123456',
      ),
    );
    expect(navigate).toHaveBeenCalledWith('/home');
  });

  it('shows an error and stays on the code form when the code is invalid', async () => {
    mockSignin.mockRejectedValue({ errorCode: 'LOGIN_RECOVERY_REQUIRED' });
    mockLoginWithCode.mockRejectedValue({
      userMessage: 'Ce code est invalide ou expiré.',
    });
    render(<LoginForm initialEmail="user@example.com" />);

    const user = userEvent.setup();
    await user.type(screen.getByTestId('login-password-input'), VALID_PWD);
    await user.click(screen.getByTestId('login-submit-button'));

    await user.type(
      await screen.findByTestId('login-recovery-code-input'),
      '000000',
    );
    await user.click(screen.getByTestId('login-recovery-code-submit-button'));

    expect(
      await screen.findByTestId('login-recovery-code-error-alert'),
    ).toHaveTextContent('Ce code est invalide ou expiré.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('resends the recovery code and shows the confirmation', async () => {
    mockSignin.mockRejectedValue({ errorCode: 'LOGIN_RECOVERY_REQUIRED' });
    mockResendLoginCode.mockResolvedValue({ data: {} });
    render(<LoginForm initialEmail="user@example.com" />);

    const user = userEvent.setup();
    await user.type(screen.getByTestId('login-password-input'), VALID_PWD);
    await user.click(screen.getByTestId('login-submit-button'));

    const resendBtn = await screen.findByTestId('resend-login-code-button');
    await user.click(resendBtn);

    await waitFor(() =>
      expect(mockResendLoginCode).toHaveBeenCalledWith('user@example.com'),
    );
    expect(
      await screen.findByTestId('resend-login-code-confirmation'),
    ).toBeInTheDocument();
  });

  describe('second facteur', () => {
    it('shows the code form instead of redirecting when a code is required', async () => {
      mockSignin.mockResolvedValue({
        twoFactorRequired: true,
        challengeToken: 'challenge',
      });
      render(<LoginForm />);

      await fillAndSubmit('admin@example.com', VALID_PWD);

      expect(await screen.findByTestId('two-factor-form')).toBeInTheDocument();
      expect(refresh).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('opens the session and redirects once the code is accepted', async () => {
      mockSignin.mockResolvedValue({
        twoFactorRequired: true,
        challengeToken: 'challenge',
      });
      mockVerifyTwoFactor.mockResolvedValue({});
      refresh.mockResolvedValue({ role: Role.ADMIN });
      render(<LoginForm />);
      await fillAndSubmit('admin@example.com', VALID_PWD);

      const user = userEvent.setup();
      await user.type(
        await screen.findByTestId('two-factor-code-input'),
        '123456',
      );
      await user.click(screen.getByTestId('two-factor-submit-button'));

      await waitFor(() => expect(navigate).toHaveBeenCalledWith('/admin'));
      expect(mockVerifyTwoFactor).toHaveBeenCalledWith('challenge', '123456');
    });

    it('asks for the authenticator app code for an admin in TOTP', async () => {
      mockSignin.mockResolvedValue({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'TOTP',
      });
      render(<LoginForm />);
      await fillAndSubmit('admin@example.com', VALID_PWD);

      expect(await screen.findByTestId('two-factor-info')).toHaveTextContent(
        /application d'authentification/,
      );
      expect(
        screen.queryByTestId('two-factor-resend-button'),
      ).not.toBeInTheDocument();
    });

    it('switches to the login recovery form after too many TOTP failures', async () => {
      mockSignin.mockResolvedValue({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'TOTP',
      });
      mockVerifyTwoFactor.mockRejectedValue({
        errorCode: 'LOGIN_RECOVERY_REQUIRED',
        userMessage: 'Un code de connexion vous a été envoyé par mail.',
      });
      render(<LoginForm />);
      await fillAndSubmit('admin@example.com', VALID_PWD);

      const user = userEvent.setup();
      await user.type(
        await screen.findByTestId('two-factor-code-input'),
        '000000',
      );
      await user.click(screen.getByTestId('two-factor-submit-button'));

      expect(
        await screen.findByTestId('login-recovery-code-form'),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('two-factor-form')).not.toBeInTheDocument();
    });

    it('tells when the code already sent is still the one to use', async () => {
      mockSignin.mockResolvedValue({
        twoFactorRequired: true,
        challengeToken: 'challenge',
        method: 'EMAIL',
        codeDelivery: 'already-sent',
      });
      render(<LoginForm />);
      await fillAndSubmit('admin@example.com', VALID_PWD);

      expect(await screen.findByTestId('two-factor-info')).toHaveTextContent(
        /déjà été envoyé/,
      );
    });

    it('goes back to an empty password field', async () => {
      mockSignin.mockResolvedValue({
        twoFactorRequired: true,
        challengeToken: 'challenge',
      });
      render(<LoginForm />);
      await fillAndSubmit('admin@example.com', VALID_PWD);

      await userEvent
        .setup()
        .click(await screen.findByTestId('two-factor-restart-button'));

      expect(screen.getByTestId('login-form')).toBeInTheDocument();
      expect(screen.getByTestId('login-email-input')).toHaveValue(
        'admin@example.com',
      );
      expect(screen.getByTestId('login-password-input')).toHaveValue('');
    });

    it('after a recovery code on a protected account, asks for the password again', async () => {
      mockSignin.mockRejectedValue({
        errorCode: 'LOGIN_RECOVERY_REQUIRED',
        userMessage: 'Compte bloqué.',
      });
      mockLoginWithCode.mockResolvedValue({ passwordLoginRequired: true });
      render(<LoginForm initialEmail="user@example.com" />);

      const user = userEvent.setup();
      await user.type(screen.getByTestId('login-password-input'), VALID_PWD);
      await user.click(screen.getByTestId('login-submit-button'));
      await user.type(
        await screen.findByTestId('login-recovery-code-input'),
        '123456',
      );
      await user.click(screen.getByTestId('login-recovery-code-submit-button'));

      expect(await screen.findByTestId('login-info-alert')).toHaveTextContent(
        /débloqué/,
      );
      expect(screen.getByTestId('login-password-input')).toHaveValue('');
      expect(screen.queryByTestId('login-error-alert')).not.toBeInTheDocument();
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});
