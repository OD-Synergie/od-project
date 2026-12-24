import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./TotpEnrollmentSteps', () => ({
  TotpEnrollmentSteps: ({
    mode,
    onDone,
    onCancel,
  }: {
    mode: string;
    onDone: () => void;
    onCancel?: () => void;
  }) => (
    <div data-testid="steps" data-mode={mode}>
      <button data-testid="steps-done" onClick={onDone} />
      <button data-testid="steps-cancel" onClick={onCancel} />
    </div>
  ),
}));

import { TotpSection } from './TotpSection';

const onChanged = vi.fn();

beforeEach(() => {
  onChanged.mockReset();
});

describe('TotpSection', () => {
  it('offers to replace an active app, and nothing else', () => {
    render(<TotpSection method="TOTP" onChanged={onChanged} />);

    expect(screen.getByTestId('totp-status')).toHaveTextContent('Active');
    expect(screen.getByTestId('replace-totp-button')).toBeInTheDocument();
    expect(screen.queryByTestId('disable-totp-button')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('regenerate-backup-codes-button'),
    ).not.toBeInTheDocument();
  });

  it('says that the app must be enabled when there is none', () => {
    render(<TotpSection method="EMAIL" onChanged={onChanged} />);

    expect(screen.getByTestId('totp-status')).toHaveTextContent('À activer');
    expect(screen.queryByTestId('replace-totp-button')).not.toBeInTheDocument();
  });

  it('opens the replacement and reloads the profile once done', async () => {
    render(<TotpSection method="TOTP" onChanged={onChanged} />);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('replace-totp-button'));
    expect(screen.getByTestId('steps')).toHaveAttribute('data-mode', 'replace');
    await user.click(screen.getByTestId('steps-done'));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(screen.queryByTestId('totp-replace-dialog')).not.toBeInTheDocument();
  });

  it('closes the replacement without reloading on cancel', async () => {
    render(<TotpSection method="TOTP" onChanged={onChanged} />);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('replace-totp-button'));
    await user.click(screen.getByTestId('steps-cancel'));

    expect(screen.queryByTestId('totp-replace-dialog')).not.toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
