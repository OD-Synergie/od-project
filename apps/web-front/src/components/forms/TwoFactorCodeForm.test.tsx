import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@api/auth.api', () => ({
  verifyTwoFactor: vi.fn(),
  resendTwoFactor: vi.fn(),
}));

import { verifyTwoFactor, resendTwoFactor } from '@api/auth.api';
import { TwoFactorCodeForm } from './TwoFactorCodeForm';
import type { CodeDelivery, TwoFactorMethod } from '@typings/auth';

const mockVerify = verifyTwoFactor as unknown as ReturnType<typeof vi.fn>;
const mockResend = resendTwoFactor as unknown as ReturnType<typeof vi.fn>;
const onSuccess = vi.fn();
const onRestart = vi.fn();
const onRecoveryRequired = vi.fn();

beforeEach(() => {
  onRecoveryRequired.mockReset();
  mockVerify.mockReset();
  mockResend.mockReset();
  onSuccess.mockReset().mockResolvedValue(undefined);
  onRestart.mockReset();
});

const renderForm = (
  method: TwoFactorMethod = 'EMAIL',
  codeDelivery?: CodeDelivery,
) =>
  render(
    <TwoFactorCodeForm
      challengeToken="challenge"
      method={method}
      codeDelivery={codeDelivery}
      onSuccess={onSuccess}
      onRestart={onRestart}
      onRecoveryRequired={onRecoveryRequired}
    />,
  );

async function submitCode(code: string) {
  const user = userEvent.setup();
  if (code) await user.type(screen.getByTestId('two-factor-code-input'), code);
  await user.click(screen.getByTestId('two-factor-submit-button'));
}

describe('TwoFactorCodeForm', () => {
  it('tells where the code was sent and how long it is valid', () => {
    renderForm();
    expect(screen.getByTestId('two-factor-info')).toHaveTextContent(
      /par mail.*5 minutes/,
    );
  });

  it('sends the code with the challenge token, then hands over to the parent', async () => {
    mockVerify.mockResolvedValue({});
    renderForm();

    await submitCode('012345');

    await waitFor(() =>
      expect(mockVerify).toHaveBeenCalledWith('challenge', '012345'),
    );
    expect(onSuccess).toHaveBeenCalled();
  });

  it('rejects a malformed code without calling the API', async () => {
    renderForm();

    await submitCode('12a');

    expect(screen.getByTestId('two-factor-error')).toHaveTextContent(
      'Code invalide',
    );
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('shows the server message on a wrong code and stays on the form', async () => {
    mockVerify.mockRejectedValue({
      errorCode: 'INVALID_TWO_FACTOR_CODE',
      userMessage: 'Ce code est invalide ou expiré.',
    });
    renderForm();

    await submitCode('000000');

    expect(await screen.findByTestId('two-factor-error')).toHaveTextContent(
      'Ce code est invalide ou expiré.',
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('resends a code and confirms without telling whether one left', async () => {
    mockResend.mockResolvedValue({});
    renderForm();

    await userEvent
      .setup()
      .click(screen.getByTestId('two-factor-resend-button'));

    expect(mockResend).toHaveBeenCalledWith('challenge');
    expect(
      await screen.findByTestId('two-factor-resend-confirmation'),
    ).toBeInTheDocument();
  });

  it('confirms the resend even when the request fails', async () => {
    mockResend.mockRejectedValue(new Error('network'));
    renderForm();

    await userEvent
      .setup()
      .click(screen.getByTestId('two-factor-resend-button'));

    expect(
      await screen.findByTestId('two-factor-resend-confirmation'),
    ).toBeInTheDocument();
  });

  it('goes back to the password form', async () => {
    renderForm();
    await userEvent
      .setup()
      .click(screen.getByTestId('two-factor-restart-button'));
    expect(onRestart).toHaveBeenCalled();
  });

  describe('authenticator app (TOTP)', () => {
    it('asks for the code of the app, without any resend button', () => {
      renderForm('TOTP');

      expect(screen.getByTestId('two-factor-info')).toHaveTextContent(
        /application d'authentification/,
      );
      expect(
        screen.queryByTestId('two-factor-resend-button'),
      ).not.toBeInTheDocument();
    });

    it('sends the 6-digit code of the app, with no backup code option', async () => {
      mockVerify.mockResolvedValue({});
      renderForm('TOTP');

      expect(
        screen.queryByTestId('two-factor-backup-toggle'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('two-factor-info')).toHaveTextContent(
        /super administrateur/,
      );
      await submitCode('123456');

      await waitFor(() =>
        expect(mockVerify).toHaveBeenCalledWith('challenge', '123456'),
      );
      expect(onSuccess).toHaveBeenCalled();
    });

    it('shows the server message on a wrong code', async () => {
      mockVerify.mockRejectedValue({
        errorCode: 'INVALID_TOTP_CODE',
        userMessage: 'Code incorrect ou déjà utilisé.',
      });
      renderForm('TOTP');

      await submitCode('000000');

      expect(await screen.findByTestId('two-factor-error')).toHaveTextContent(
        'Code incorrect ou déjà utilisé.',
      );
      expect(onRecoveryRequired).not.toHaveBeenCalled();
    });

    it('hands over to the login recovery after too many failures', async () => {
      mockVerify.mockRejectedValue({
        errorCode: 'LOGIN_RECOVERY_REQUIRED',
        userMessage: 'Un code de connexion vous a été envoyé par mail.',
      });
      renderForm('TOTP');

      await submitCode('000000');

      await waitFor(() =>
        expect(onRecoveryRequired).toHaveBeenCalledWith(
          'Un code de connexion vous a été envoyé par mail.',
        ),
      );
      expect(screen.queryByTestId('two-factor-error')).not.toBeInTheDocument();
    });
  });

  it('says that the code already sent is still valid, and keeps the resend button', () => {
    renderForm('EMAIL', 'already-sent');

    expect(screen.getByTestId('two-factor-info')).toHaveTextContent(
      /déjà été envoyé/,
    );
    expect(screen.getByTestId('two-factor-resend-button')).toBeInTheDocument();
  });

  it('says that no code left when the daily quota is reached, without a resend button', () => {
    renderForm('EMAIL', 'quota-reached');

    expect(screen.getByTestId('two-factor-info')).toHaveTextContent(
      /aucun nouveau code/,
    );
    expect(
      screen.queryByTestId('two-factor-resend-button'),
    ).not.toBeInTheDocument();
  });
});
