import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const replace = vi.fn();
const push = vi.fn();
const refresh = vi.fn();
const logout = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
}));
vi.mock('@hooks/useAuth', () => ({
  useAuth: () => ({ refresh, logout }),
}));
vi.mock('@pages/user/TotpEnrollmentSteps', () => ({
  TotpEnrollmentSteps: ({
    mode,
    onDone,
    onCancel,
  }: {
    mode: string;
    onDone: () => void;
    onCancel?: () => void;
  }) => (
    <div
      data-testid="steps"
      data-mode={mode}
      data-cancellable={String(onCancel !== undefined)}
    >
      <button data-testid="steps-done" onClick={onDone} />
    </div>
  ),
}));

import { TotpSetupPage } from './TotpSetupPage';

beforeEach(() => {
  replace.mockReset();
  push.mockReset();
  refresh.mockReset().mockResolvedValue(null);
  logout.mockReset().mockResolvedValue(undefined);
});

describe('TotpSetupPage', () => {
  it('explains why and starts the enrollment, with no way to skip it', () => {
    render(<TotpSetupPage />);

    expect(screen.getByTestId('totp-setup-intro')).toHaveTextContent(
      'administrateur',
    );
    expect(screen.getByTestId('steps')).toHaveAttribute('data-mode', 'enroll');
    expect(screen.getByTestId('steps')).toHaveAttribute(
      'data-cancellable',
      'false',
    );
  });

  it('reloads the profile then opens the administration once enabled', async () => {
    render(<TotpSetupPage />);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('steps-done'));

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin'));
    expect(refresh).toHaveBeenCalled();
    expect(refresh.mock.invocationCallOrder[0]).toBeLessThan(
      replace.mock.invocationCallOrder[0],
    );
  });

  it('lets the admin log out', async () => {
    render(<TotpSetupPage />);
    const user = userEvent.setup();

    await user.click(screen.getByTestId('totp-setup-logout-button'));

    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(logout).toHaveBeenCalled();
  });
});
