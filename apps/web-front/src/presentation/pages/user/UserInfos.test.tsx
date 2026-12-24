import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const logout = vi.fn();
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ logout }) }));
vi.mock('@api/users.api', () => ({ getMyInfos: vi.fn(), deleteUser: vi.fn() }));

import { getMyInfos, deleteUser } from '@api/users.api';
import { UserInfos } from './UserInfos';
import { TestQueryProvider } from '../../../test/queryClient';
import { Role } from '@typings/auth';

const mockGetInfos = getMyInfos as unknown as ReturnType<typeof vi.fn>;
const mockDelete = deleteUser as unknown as ReturnType<typeof vi.fn>;

const profile = {
  user: {
    id: 'u1',
    firstName: 'Alice',
    lastName: 'Doe',
    email: 'alice@example.com',
    role: Role.USER,
    userInfos: { gender: 'FEMALE', birthdate: '1990-05-17' },
  },
};

const renderPage = () =>
  render(
    <TestQueryProvider>
      <UserInfos />
    </TestQueryProvider>,
  );

beforeEach(() => {
  logout.mockReset();
  mockGetInfos.mockReset();
  mockDelete.mockReset();
});

describe('UserInfos — states', () => {
  it('shows a spinner while loading', () => {
    mockGetInfos.mockReturnValue(new Promise(() => {})); // jamais résolu
    renderPage();
    expect(screen.getByTestId('loading-spinner')).toBeInTheDocument();
  });

  it('shows an error alert when the infos query fails', async () => {
    mockGetInfos.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByTestId('error-alert')).toHaveTextContent(
      'Impossible de charger vos informations',
    );
  });

  it('renders the profile details when loaded', async () => {
    mockGetInfos.mockResolvedValue(profile);
    renderPage();

    expect(await screen.findByTestId('userinfos-page')).toBeInTheDocument();
    expect(screen.getByTestId('user-fullname')).toHaveTextContent('Alice Doe');
    expect(screen.getByTestId('user-email')).toHaveTextContent(
      'alice@example.com',
    );
    expect(screen.getByTestId('user-gender')).toHaveTextContent('Femme');
    // Date complète au format français, sans décalage de fuseau.
    expect(screen.getByTestId('user-birthdate')).toHaveTextContent(
      '17/05/1990',
    );
  });
});

describe('UserInfos — account deletion', () => {
  beforeEach(() => mockGetInfos.mockResolvedValue(profile));

  it('opens then cancels the confirmation dialog', async () => {
    renderPage();
    await screen.findByTestId('userinfos-page');

    fireEvent.click(screen.getByTestId('delete-account-button'));
    expect(
      screen.getByTestId('delete-confirmation-dialog'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('cancel-delete-button'));
    expect(
      screen.queryByTestId('delete-confirmation-dialog'),
    ).not.toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('deletes the account then logs out on confirmation', async () => {
    mockDelete.mockResolvedValue(undefined);
    logout.mockResolvedValue(undefined);
    renderPage();
    await screen.findByTestId('userinfos-page');

    fireEvent.click(screen.getByTestId('delete-account-button'));
    fireEvent.change(screen.getByTestId('delete-password-input'), {
      target: { value: 'Secret123!' },
    });
    fireEvent.click(screen.getByTestId('confirm-delete-button'));

    await waitFor(() =>
      expect(mockDelete).toHaveBeenCalledWith('u1', 'Secret123!'),
    );
    await waitFor(() => expect(logout).toHaveBeenCalled());
  });

  it('shows an error and closes the dialog when deletion fails', async () => {
    mockDelete.mockRejectedValue(new Error('500'));
    renderPage();
    await screen.findByTestId('userinfos-page');

    fireEvent.click(screen.getByTestId('delete-account-button'));
    fireEvent.change(screen.getByTestId('delete-password-input'), {
      target: { value: 'Secret123!' },
    });
    fireEvent.click(screen.getByTestId('confirm-delete-button'));

    expect(await screen.findByTestId('error-alert')).toHaveTextContent(
      'Impossible de supprimer votre compte',
    );
  });

  it('keeps the confirm button disabled until a password is typed', async () => {
    renderPage();
    await screen.findByTestId('userinfos-page');

    fireEvent.click(screen.getByTestId('delete-account-button'));
    expect(screen.getByTestId('confirm-delete-button')).toBeDisabled();

    fireEvent.change(screen.getByTestId('delete-password-input'), {
      target: { value: 'x' },
    });
    expect(screen.getByTestId('confirm-delete-button')).toBeEnabled();
  });

  it.each([
    ['INVALID_PASSWORD', 'Mot de passe incorrect'],
    ['LAST_ADMIN', 'Impossible de supprimer le dernier administrateur'],
  ])(
    'shows the %s error inside the dialog and keeps it open',
    async (errorCode, userMessage) => {
      mockDelete.mockRejectedValue({ errorCode, userMessage });
      renderPage();
      await screen.findByTestId('userinfos-page');

      fireEvent.click(screen.getByTestId('delete-account-button'));
      fireEvent.change(screen.getByTestId('delete-password-input'), {
        target: { value: 'wrong' },
      });
      fireEvent.click(screen.getByTestId('confirm-delete-button'));

      expect(await screen.findByTestId('delete-error')).toHaveTextContent(
        userMessage,
      );
      expect(
        screen.getByTestId('delete-confirmation-dialog'),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('error-alert')).not.toBeInTheDocument();
    },
  );

  it('does not branch on the message text: an unknown errorCode closes the dialog', async () => {
    mockDelete.mockRejectedValue({
      errorCode: 'OTHER',
      userMessage: 'Mot de passe incorrect',
    });
    renderPage();
    await screen.findByTestId('userinfos-page');

    fireEvent.click(screen.getByTestId('delete-account-button'));
    fireEvent.change(screen.getByTestId('delete-password-input'), {
      target: { value: 'x' },
    });
    fireEvent.click(screen.getByTestId('confirm-delete-button'));

    expect(await screen.findByTestId('error-alert')).toBeInTheDocument();
    expect(
      screen.queryByTestId('delete-confirmation-dialog'),
    ).not.toBeInTheDocument();
  });
});

describe('UserInfos — double authentification', () => {
  it('shows the setting from the profile', async () => {
    mockGetInfos.mockResolvedValue({
      user: {
        ...profile.user,
        twoFactorEnabled: true,
        twoFactorMandatory: false,
      },
    });
    renderPage();

    expect(
      await screen.findByTestId('two-factor-settings'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('two-factor-enabled-radio')).toBeChecked();
    expect(screen.getByTestId('two-factor-enabled-radio')).not.toBeDisabled();
  });

  it('locks it for an administrator', async () => {
    mockGetInfos.mockResolvedValue({
      user: {
        ...profile.user,
        role: Role.ADMIN,
        userInfos: undefined,
        twoFactorEnabled: true,
        twoFactorMandatory: true,
      },
    });
    renderPage();

    expect(
      await screen.findByTestId('two-factor-mandatory-note'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('two-factor-disabled-radio')).toBeDisabled();
  });
});
