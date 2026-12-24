import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@api/auth.api', () => ({ changePassword: vi.fn() }));

import { changePassword } from '@api/auth.api';
import { ChangePasswordSettings } from './ChangePasswordSettings';

const mockChange = vi.mocked(changePassword);
const OLD = 'Ancien-mdp-123!';
const NEW = 'Nouveau-mdp-456!';

function submit(current: string, next: string, confirm = next) {
  const fill = (field: string, value: string) =>
    fireEvent.change(screen.getByTestId(`change-password-${field}-input`), {
      target: { value },
    });
  fill('currentPassword', current);
  fill('newPassword', next);
  fill('confirmPassword', confirm);
  fireEvent.click(screen.getByTestId('change-password-submit'));
}

describe('ChangePasswordSettings', () => {
  beforeEach(() => {
    mockChange.mockReset();
    render(<ChangePasswordSettings />);
  });

  it('changes the password, confirms it and empties the form', async () => {
    mockChange.mockResolvedValue(undefined);
    submit(OLD, NEW);

    expect(
      await screen.findByTestId('change-password-success'),
    ).toBeInTheDocument();
    expect(mockChange).toHaveBeenCalledWith(OLD, NEW);
    expect(
      screen.getByTestId('change-password-currentPassword-input'),
    ).toHaveValue('');
  });

  it.each([
    ['a weak password', [OLD, 'faible', 'faible'], 'newPassword'],
    ['the same password', [OLD, OLD, OLD], 'newPassword'],
    ['a wrong confirmation', [OLD, NEW, 'autre'], 'confirmPassword'],
    ['no current password', ['', NEW, NEW], 'currentPassword'],
  ])('refuses %s without calling the API', (_case, values, field) => {
    const [current, next, confirm] = values;
    submit(current, next, confirm);

    expect(
      screen.getByTestId(`change-password-${field}-error`),
    ).toBeInTheDocument();
    expect(mockChange).not.toHaveBeenCalled();
  });

  it('points at the current password when it is wrong (INVALID_PASSWORD)', async () => {
    mockChange.mockRejectedValue({ errorCode: 'INVALID_PASSWORD' });
    submit(OLD, NEW);

    expect(
      await screen.findByTestId('change-password-currentPassword-error'),
    ).toHaveTextContent('Mot de passe incorrect');
    expect(
      screen.queryByTestId('change-password-error'),
    ).not.toBeInTheDocument();
  });

  it('shows any other failure in the card', async () => {
    mockChange.mockRejectedValue({ userMessage: 'Trop de requêtes' });
    submit(OLD, NEW);

    expect(
      await screen.findByTestId('change-password-error'),
    ).toHaveTextContent('Trop de requêtes');
    expect(
      screen.queryByTestId('change-password-success'),
    ).not.toBeInTheDocument();
  });
});
