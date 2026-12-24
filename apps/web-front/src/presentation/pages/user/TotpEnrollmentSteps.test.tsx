import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@api/auth.api', () => ({
  startTotp: vi.fn(),
  confirmTotp: vi.fn(),
  startTotpReplacement: vi.fn(),
  confirmTotpReplacement: vi.fn(),
}));
vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn() },
}));

import QRCode from 'qrcode';
import {
  startTotp,
  confirmTotp,
  startTotpReplacement,
  confirmTotpReplacement,
} from '@api/auth.api';
import {
  TotpEnrollmentSteps,
  formatSecret,
  type TotpEnrollmentMode,
} from './TotpEnrollmentSteps';

const mockStart = vi.mocked(startTotp);
const mockConfirm = vi.mocked(confirmTotp);
const mockStartReplace = vi.mocked(startTotpReplacement);
const mockConfirmReplace = vi.mocked(confirmTotpReplacement);
const mockQr = vi.mocked(
  QRCode.toDataURL as unknown as (uri: string) => Promise<string>,
);
const onDone = vi.fn();
const onCancel = vi.fn();
const ENROLLMENT = {
  secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
  otpauthUri: 'otpauth://totp/OD:admin?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
};

beforeEach(() => {
  for (const mock of [
    mockStart,
    mockConfirm,
    mockStartReplace,
    mockConfirmReplace,
  ]) {
    mock.mockReset();
  }
  mockQr.mockReset().mockResolvedValue('data:image/png;base64,QR');
  onDone.mockReset();
  onCancel.mockReset();
});

function renderSteps(mode: TotpEnrollmentMode = 'enroll', cancel = true) {
  render(
    <TotpEnrollmentSteps
      mode={mode}
      onDone={onDone}
      onCancel={cancel ? onCancel : undefined}
    />,
  );
  return userEvent.setup();
}

async function reachScanStep() {
  mockStart.mockResolvedValue(ENROLLMENT);
  const user = renderSteps();
  await user.type(screen.getByTestId('totp-password-input'), 'secret');
  await user.click(screen.getByTestId('totp-password-confirm-button'));
  await screen.findByTestId('totp-qr-code');
  return user;
}

describe('TotpEnrollmentSteps', () => {
  it('groups the secret by 4 characters', () => {
    expect(formatSecret('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
  });

  describe('enroll', () => {
    it('asks the password first and shows its error', async () => {
      mockStart.mockRejectedValue({
        errorCode: 'INVALID_PASSWORD',
        userMessage: 'Mot de passe incorrect',
      });
      const user = renderSteps();

      expect(screen.getByTestId('totp-password-confirm-button')).toBeDisabled();
      expect(
        screen.queryByTestId('totp-current-code-input'),
      ).not.toBeInTheDocument();
      await user.type(screen.getByTestId('totp-password-input'), 'wrong');
      await user.click(screen.getByTestId('totp-password-confirm-button'));

      expect(
        await screen.findByTestId('settings-dialog-error'),
      ).toHaveTextContent('Mot de passe incorrect');
      expect(mockStart).toHaveBeenCalledWith('wrong');
    });

    it('shows the QR code of the otpauth URI, and the secret only on request', async () => {
      const user = await reachScanStep();

      expect(mockQr).toHaveBeenCalledWith(ENROLLMENT.otpauthUri, {
        margin: 1,
        width: 192,
      });
      expect(screen.getByTestId('totp-qr-code')).toHaveAttribute(
        'src',
        'data:image/png;base64,QR',
      );
      expect(screen.queryByTestId('totp-secret')).not.toBeInTheDocument();

      await user.click(screen.getByTestId('totp-reveal-secret-button'));
      expect(screen.getByTestId('totp-secret')).toHaveTextContent(
        'JBSW Y3DP EHPK 3PXP',
      );
    });

    it('reveals the secret when the QR code cannot be drawn', async () => {
      mockQr.mockRejectedValue(new Error('canvas'));
      mockStart.mockResolvedValue(ENROLLMENT);
      const user = renderSteps();
      await user.type(screen.getByTestId('totp-password-input'), 'secret');
      await user.click(screen.getByTestId('totp-password-confirm-button'));

      expect(await screen.findByTestId('totp-secret')).toBeInTheDocument();
    });

    it('shows the error of a wrong first code and stays on the step', async () => {
      mockConfirm.mockRejectedValue({
        errorCode: 'INVALID_TOTP_CODE',
        userMessage: 'Code incorrect ou déjà utilisé.',
      });
      const user = await reachScanStep();

      await user.type(screen.getByTestId('totp-code-input'), '000000');
      await user.click(screen.getByTestId('totp-code-confirm-button'));

      expect(
        await screen.findByTestId('settings-dialog-error'),
      ).toHaveTextContent('Code incorrect ou déjà utilisé.');
      expect(screen.getByTestId('totp-qr-code')).toBeInTheDocument();
      expect(screen.getByTestId('totp-code-input')).toHaveValue('');
      expect(onDone).not.toHaveBeenCalled();
    });

    it('enables the app with the first code, without any backup code', async () => {
      mockConfirm.mockResolvedValue(undefined);
      const user = await reachScanStep();

      await user.type(screen.getByTestId('totp-code-input'), '123456');
      await user.click(screen.getByTestId('totp-code-confirm-button'));

      await waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(mockConfirm).toHaveBeenCalledWith('123456');
      expect(screen.queryByTestId('backup-code')).not.toBeInTheDocument();
    });

    it('cancels without enabling anything', async () => {
      const user = await reachScanStep();

      await user.click(screen.getByTestId('totp-code-cancel-button'));

      expect(onCancel).toHaveBeenCalled();
      expect(mockConfirm).not.toHaveBeenCalled();
    });

    it('has no cancel button when none is given', () => {
      renderSteps('enroll', false);
      expect(
        screen.queryByTestId('totp-password-cancel-button'),
      ).not.toBeInTheDocument();
    });
  });

  describe('replace', () => {
    it('asks the password and a code of the current app', async () => {
      mockStartReplace.mockResolvedValue(ENROLLMENT);
      const user = renderSteps('replace');

      await user.type(screen.getByTestId('totp-password-input'), 'secret');
      expect(screen.getByTestId('totp-password-confirm-button')).toBeDisabled();
      await user.type(screen.getByTestId('totp-current-code-input'), '111111');
      await user.click(screen.getByTestId('totp-password-confirm-button'));

      expect(await screen.findByTestId('totp-qr-code')).toBeInTheDocument();
      expect(mockStartReplace).toHaveBeenCalledWith('secret', '111111');
      expect(mockStart).not.toHaveBeenCalled();
    });

    it('shows the refusal of the current code and clears it', async () => {
      mockStartReplace.mockRejectedValue({
        errorCode: 'INVALID_TOTP_CODE',
        userMessage: 'Code incorrect ou déjà utilisé.',
      });
      const user = renderSteps('replace');

      await user.type(screen.getByTestId('totp-password-input'), 'secret');
      await user.type(screen.getByTestId('totp-current-code-input'), '000000');
      await user.click(screen.getByTestId('totp-password-confirm-button'));

      expect(
        await screen.findByTestId('settings-dialog-error'),
      ).toHaveTextContent('Code incorrect ou déjà utilisé.');
      expect(screen.getByTestId('totp-current-code-input')).toHaveValue('');
    });

    it('confirms the new app with its code', async () => {
      mockStartReplace.mockResolvedValue(ENROLLMENT);
      mockConfirmReplace.mockResolvedValue(undefined);
      const user = renderSteps('replace');
      await user.type(screen.getByTestId('totp-password-input'), 'secret');
      await user.type(screen.getByTestId('totp-current-code-input'), '111111');
      await user.click(screen.getByTestId('totp-password-confirm-button'));
      await screen.findByTestId('totp-qr-code');

      await user.type(screen.getByTestId('totp-code-input'), '222222');
      await user.click(screen.getByTestId('totp-code-confirm-button'));

      await waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(mockConfirmReplace).toHaveBeenCalledWith('222222');
      expect(mockConfirm).not.toHaveBeenCalled();
    });
  });
});
