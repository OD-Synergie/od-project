import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@api/auth.api', () => ({ setTwoFactor: vi.fn() }));

import { setTwoFactor } from '@api/auth.api';
import { TwoFactorSettings } from './TwoFactorSettings';

const mockSet = setTwoFactor as unknown as ReturnType<typeof vi.fn>;
const onChanged = vi.fn();

beforeEach(() => {
  mockSet.mockReset();
  onChanged.mockReset().mockResolvedValue(undefined);
});

const renderCard = (enabled: boolean, mandatory = false) =>
  render(
    <TwoFactorSettings
      enabled={enabled}
      mandatory={mandatory}
      onChanged={onChanged}
    />,
  );

describe('TwoFactorSettings', () => {
  it('reflects the current state', () => {
    renderCard(false);
    expect(screen.getByTestId('two-factor-disabled-radio')).toBeChecked();
    expect(screen.getByTestId('two-factor-enabled-radio')).not.toBeChecked();
  });

  it('enables immediately, without asking for the password', async () => {
    mockSet.mockResolvedValue({ twoFactorEnabled: true });
    renderCard(false);

    await userEvent
      .setup()
      .click(screen.getByTestId('two-factor-enabled-radio'));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mockSet).toHaveBeenCalledWith(true);
    expect(
      screen.queryByTestId('two-factor-disable-dialog'),
    ).not.toBeInTheDocument();
  });

  it('shows an error when enabling fails', async () => {
    mockSet.mockRejectedValue(new Error('boom'));
    renderCard(false);

    await userEvent
      .setup()
      .click(screen.getByTestId('two-factor-enabled-radio'));

    expect(
      await screen.findByTestId('two-factor-settings-error'),
    ).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('asks for the password to disable, then disables', async () => {
    mockSet.mockResolvedValue({ twoFactorEnabled: false });
    renderCard(true);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('two-factor-disabled-radio'));
    expect(mockSet).not.toHaveBeenCalled();
    expect(
      screen.getByTestId('two-factor-confirm-disable-button'),
    ).toBeDisabled();

    await user.type(screen.getByTestId('two-factor-password-input'), 'secret');
    await user.click(screen.getByTestId('two-factor-confirm-disable-button'));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mockSet).toHaveBeenCalledWith(false, 'secret');
    expect(
      screen.queryByTestId('two-factor-disable-dialog'),
    ).not.toBeInTheDocument();
  });

  it('keeps the dialog open on a wrong password (INVALID_PASSWORD)', async () => {
    mockSet.mockRejectedValue({
      errorCode: 'INVALID_PASSWORD',
      userMessage: 'Mot de passe incorrect',
    });
    renderCard(true);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('two-factor-disabled-radio'));
    await user.type(screen.getByTestId('two-factor-password-input'), 'wrong');
    await user.click(screen.getByTestId('two-factor-confirm-disable-button'));

    expect(
      await screen.findByTestId('two-factor-dialog-error'),
    ).toHaveTextContent('Mot de passe incorrect');
    expect(screen.getByTestId('two-factor-disable-dialog')).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('closes the dialog and shows other errors on the card', async () => {
    mockSet.mockRejectedValue({
      errorCode: 'TWO_FACTOR_MANDATORY',
      userMessage: 'Obligatoire pour les administrateurs.',
    });
    renderCard(true);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('two-factor-disabled-radio'));
    await user.type(screen.getByTestId('two-factor-password-input'), 'secret');
    await user.click(screen.getByTestId('two-factor-confirm-disable-button'));

    expect(
      await screen.findByTestId('two-factor-settings-error'),
    ).toHaveTextContent('Obligatoire pour les administrateurs.');
    expect(
      screen.queryByTestId('two-factor-disable-dialog'),
    ).not.toBeInTheDocument();
  });

  it('cancels without changing anything', async () => {
    renderCard(true);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('two-factor-disabled-radio'));
    await user.click(screen.getByTestId('two-factor-cancel-button'));

    expect(
      screen.queryByTestId('two-factor-disable-dialog'),
    ).not.toBeInTheDocument();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('locks the choice for an administrator', () => {
    renderCard(true, true);

    expect(screen.getByTestId('two-factor-enabled-radio')).toBeDisabled();
    expect(screen.getByTestId('two-factor-disabled-radio')).toBeDisabled();
    expect(screen.getByTestId('two-factor-mandatory-note')).toBeInTheDocument();
  });

  it('shows the method section to an admin only', () => {
    const { unmount } = render(
      <TwoFactorSettings
        enabled
        mandatory
        method="TOTP"
        onChanged={onChanged}
      />,
    );
    expect(screen.getByTestId('totp-status')).toHaveTextContent('Active');
    expect(screen.getByTestId('replace-totp-button')).toBeInTheDocument();
    unmount();

    renderCard(true);
    expect(screen.queryByTestId('totp-section')).not.toBeInTheDocument();
  });
});
