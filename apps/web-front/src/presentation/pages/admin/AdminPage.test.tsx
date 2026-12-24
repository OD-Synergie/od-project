import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@api/admin.api', () => ({
  getAllAdmins: vi.fn(),
  createAdmin: vi.fn(),
  unblockUser: vi.fn(),
  resendAdminInvitation: vi.fn(),
  resetAdminTotp: vi.fn(),
  revokeAdmin: vi.fn(),
}));
// Administrateur connecté : a1, super admin par défaut (sa propre ligne
// n'offre aucune action).
const authUser: { id: string; isSuperAdmin: boolean } = {
  id: 'a1',
  isSuperAdmin: true,
};
vi.mock('@hooks/useAuth', () => ({
  useAuth: () => ({ user: authUser }),
}));

import {
  getAllAdmins,
  createAdmin,
  unblockUser,
  resendAdminInvitation,
  resetAdminTotp,
  revokeAdmin,
} from '@api/admin.api';
import { AdminPage } from './AdminPage';
import { TestQueryProvider } from '../../../test/queryClient';
import { Role } from '@typings/auth';

const mockList = getAllAdmins as unknown as ReturnType<typeof vi.fn>;
const mockCreate = createAdmin as unknown as ReturnType<typeof vi.fn>;
const mockUnblock = unblockUser as unknown as ReturnType<typeof vi.fn>;

const activeAdmin = {
  id: 'a1',
  firstName: 'Alice',
  lastName: 'Admin',
  email: 'alice@example.com',
  role: Role.ADMIN,
  isBlocked: false,
};
const blockedAdmin = {
  ...activeAdmin,
  id: 'a2',
  firstName: 'Bob',
  isBlocked: true,
};

/** Saisit le mot de passe de l'acteur dans un dialogue de confirmation, puis confirme. */
async function confirmWith(testId: string, password: string) {
  const user = userEvent.setup();
  await user.type(screen.getByTestId(`${testId}-password-input`), password);
  await user.click(screen.getByTestId(`${testId}-confirm-button`));
}

const renderPage = () =>
  render(
    <TestQueryProvider>
      <AdminPage />
    </TestQueryProvider>,
  );

beforeEach(() => {
  authUser.isSuperAdmin = true;
  mockList.mockReset();
  mockCreate.mockReset();
  mockUnblock.mockReset();
});

describe('AdminPage — states & list', () => {
  it('shows a spinner while the list loads', () => {
    mockList.mockReturnValue(new Promise(() => {}));
    const { container } = renderPage();
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('shows an error alert when the list fails to load', async () => {
    mockList.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByTestId('admin-error-alert')).toHaveTextContent(
      'Impossible de charger la liste des administrateurs',
    );
  });

  it('renders the admins once loaded', async () => {
    mockList.mockResolvedValue([activeAdmin]);
    renderPage();
    await screen.findByTestId('admin-page');
    // Vue mobile + desktop → le nom apparaît 2×.
    expect(screen.getAllByTestId('admin-name')[0]).toHaveTextContent(
      'Alice Admin',
    );
  });
});

describe('AdminPage — unblock', () => {
  it('unblocks a blocked admin', async () => {
    mockList.mockResolvedValue([blockedAdmin]);
    mockUnblock.mockResolvedValue(undefined);
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getAllByTestId('unblock-admin-a2')[0]);

    // react-query v5 passe un 2e arg (contexte) → on n'assert que l'id.
    await waitFor(() => expect(mockUnblock).toHaveBeenCalled());
    expect(mockUnblock.mock.calls[0][0]).toBe('a2');
  });

  it('surfaces an unblock error in the alert', async () => {
    mockList.mockResolvedValue([blockedAdmin]);
    mockUnblock.mockRejectedValue({
      response: { data: { userMessage: 'Déblocage refusé' } },
    });
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getAllByTestId('unblock-admin-a2')[0]);

    expect(await screen.findByTestId('admin-error-alert')).toHaveTextContent(
      'Déblocage refusé',
    );
  });
});

describe('AdminPage — create admin', () => {
  beforeEach(() => mockList.mockResolvedValue([]));

  it('validates the form and does not call the API on empty submit', async () => {
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getByTestId('add-admin-button'));
    fireEvent.click(screen.getByTestId('submit-admin-button'));

    expect(
      await screen.findByText(/le prénom est requis/i),
    ).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('creates an admin and closes the dialog on success', async () => {
    mockCreate.mockResolvedValue({ id: 'a3' });
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getByTestId('add-admin-button'));
    await user.type(screen.getByTestId('admin-firstname-input'), 'New');
    await user.type(screen.getByTestId('admin-lastname-input'), 'Admin');
    await user.type(screen.getByTestId('admin-email-input'), 'new@example.com');
    await user.type(
      screen.getByTestId('admin-actor-password-input'),
      'my-secret',
    );
    fireEvent.click(screen.getByTestId('submit-admin-button'));

    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0][0]).toEqual({
      firstName: 'New',
      lastName: 'Admin',
      email: 'new@example.com',
    });
    expect(mockCreate.mock.calls[0][1]).toBe('my-secret');
    await waitFor(() =>
      expect(
        screen.queryByTestId('create-admin-dialog'),
      ).not.toBeInTheDocument(),
    );
  });

  it('shows the backend error when creation fails (dialog stays open)', async () => {
    mockCreate.mockRejectedValue({
      response: { data: { userMessage: 'Email déjà utilisé' } },
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getByTestId('add-admin-button'));
    await user.type(screen.getByTestId('admin-firstname-input'), 'New');
    await user.type(screen.getByTestId('admin-lastname-input'), 'Admin');
    await user.type(screen.getByTestId('admin-email-input'), 'dup@example.com');
    await user.type(
      screen.getByTestId('admin-actor-password-input'),
      'my-secret',
    );
    fireEvent.click(screen.getByTestId('submit-admin-button'));

    expect(await screen.findByTestId('admin-error-alert')).toHaveTextContent(
      'Email déjà utilisé',
    );
    expect(screen.getByTestId('create-admin-dialog')).toBeInTheDocument();
  });

  it('asks for the password of the acting admin before creating', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getByTestId('add-admin-button'));
    await user.type(screen.getByTestId('admin-firstname-input'), 'New');
    await user.type(screen.getByTestId('admin-lastname-input'), 'Admin');
    await user.type(screen.getByTestId('admin-email-input'), 'new@example.com');
    fireEvent.click(screen.getByTestId('submit-admin-button'));

    expect(await screen.findByTestId('admin-error-alert')).toHaveTextContent(
      'mot de passe',
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('closes the dialog on cancel', async () => {
    renderPage();
    await screen.findByTestId('admin-page');

    fireEvent.click(screen.getByTestId('add-admin-button'));
    expect(screen.getByTestId('create-admin-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('cancel-admin-button'));
    expect(screen.queryByTestId('create-admin-dialog')).not.toBeInTheDocument();
  });
});

describe('AdminPage — pending invitation', () => {
  const pending = {
    id: 'a9',
    firstName: 'Nina',
    lastName: 'Invitee',
    email: 'nina@example.com',
    role: 'ADMIN',
    isBlocked: false,
    invitationPending: true,
  };

  beforeEach(() => mockList.mockResolvedValue([pending]));

  it('shows the pending status and resends the invitation', async () => {
    vi.mocked(resendAdminInvitation).mockResolvedValue(undefined);
    renderPage();

    fireEvent.click((await screen.findAllByTestId('resend-invitation-a9'))[0]);

    expect(screen.getAllByTestId('admin-status-pending')[0]).toHaveTextContent(
      'Invitation en attente',
    );
    expect(await screen.findByTestId('admin-notice')).toHaveTextContent(
      'Invitation renvoyée',
    );
    expect(vi.mocked(resendAdminInvitation).mock.calls[0][0]).toBe('a9');
  });
});

describe('AdminPage — authenticator app (TOTP)', () => {
  const selfWithTotp = { ...activeAdmin, twoFactorMethod: 'TOTP' };
  const otherWithTotp = {
    ...activeAdmin,
    id: 'a3',
    firstName: 'Carl',
    twoFactorMethod: 'TOTP',
  };
  const otherWithEmail = {
    ...activeAdmin,
    id: 'a4',
    firstName: 'Dora',
    twoFactorMethod: 'EMAIL',
  };

  beforeEach(() => {
    vi.mocked(resetAdminTotp).mockReset();
    mockList.mockResolvedValue([selfWithTotp, otherWithTotp, otherWithEmail]);
  });

  it('shows the TOTP state of every admin, and offers the reset for others only', async () => {
    renderPage();
    await screen.findByTestId('admin-page');

    // Vue mobile + desktop : 2 badges par admin.
    const states = screen.getAllByTestId('admin-totp-status');
    expect(states).toHaveLength(6);
    expect(
      states.filter((badge) => badge.textContent === 'TOTP activé'),
    ).toHaveLength(4);
    expect(
      states.filter((badge) => badge.textContent === 'TOTP à activer'),
    ).toHaveLength(2);
    expect(screen.getAllByTestId('reset-totp-a3')).toHaveLength(2);
    expect(screen.queryByTestId('reset-totp-a1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('reset-totp-a4')).not.toBeInTheDocument();
  });

  it('resets after confirmation and tells what changes', async () => {
    vi.mocked(resetAdminTotp).mockResolvedValue(undefined);
    renderPage();

    fireEvent.click((await screen.findAllByTestId('reset-totp-a3'))[0]);
    expect(screen.getByTestId('reset-totp-dialog')).toHaveTextContent('Carl');
    expect(screen.getByTestId('reset-totp-confirm-button')).toBeDisabled();
    await confirmWith('reset-totp', 'my-secret');

    expect(await screen.findByTestId('admin-notice')).toHaveTextContent(
      'nouvelle application',
    );
    expect(resetAdminTotp).toHaveBeenCalledWith('a3', 'my-secret');
    expect(screen.queryByTestId('reset-totp-dialog')).not.toBeInTheDocument();
  });

  it('cancels without calling the API', async () => {
    renderPage();

    fireEvent.click((await screen.findAllByTestId('reset-totp-a3'))[0]);
    fireEvent.click(screen.getByTestId('reset-totp-cancel-button'));

    expect(screen.queryByTestId('reset-totp-dialog')).not.toBeInTheDocument();
    expect(resetAdminTotp).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with the server message when the reset is refused', async () => {
    vi.mocked(resetAdminTotp).mockRejectedValue({
      errorCode: 'INVALID_PASSWORD',
      userMessage: 'Mot de passe incorrect',
    });
    renderPage();

    fireEvent.click((await screen.findAllByTestId('reset-totp-a3'))[0]);
    await confirmWith('reset-totp', 'wrong');

    expect(await screen.findByTestId('reset-totp-error')).toHaveTextContent(
      'Mot de passe incorrect',
    );
    expect(screen.getByTestId('reset-totp-dialog')).toBeInTheDocument();
  });
});

describe('AdminPage — super admin rights', () => {
  const superAdmin = {
    ...activeAdmin,
    id: 'a5',
    firstName: 'Sam',
    isSuperAdmin: true,
    isBlocked: true,
    twoFactorMethod: 'TOTP',
  };
  const regular = {
    ...activeAdmin,
    id: 'a6',
    firstName: 'Rita',
    isBlocked: true,
    twoFactorMethod: 'TOTP',
  };

  beforeEach(() => {
    vi.mocked(revokeAdmin).mockReset();
    mockList.mockResolvedValue([activeAdmin, superAdmin, regular]);
  });

  it('badges the super admins and offers no action on them', async () => {
    renderPage();
    await screen.findByTestId('admin-page');

    expect(screen.getAllByTestId('admin-super-badge')).toHaveLength(2);
    expect(screen.queryByTestId('unblock-admin-a5')).not.toBeInTheDocument();
    expect(screen.queryByTestId('reset-totp-a5')).not.toBeInTheDocument();
    expect(screen.queryByTestId('revoke-admin-a5')).not.toBeInTheDocument();
    expect(screen.queryByTestId('revoke-admin-a1')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('revoke-admin-a6')).toHaveLength(2);
    expect(screen.getAllByTestId('unblock-admin-a6')).toHaveLength(2);
  });

  it('shows the panel read-only to an admin who is not a super admin', async () => {
    authUser.isSuperAdmin = false;
    renderPage();
    await screen.findByTestId('admin-page');

    expect(screen.getByTestId('admin-read-only-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('add-admin-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('unblock-admin-a6')).not.toBeInTheDocument();
    expect(screen.queryByTestId('reset-totp-a6')).not.toBeInTheDocument();
    expect(screen.queryByTestId('revoke-admin-a6')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('admin-totp-status')).toHaveLength(6);
  });

  it('revokes an admin after confirmation', async () => {
    vi.mocked(revokeAdmin).mockResolvedValue(undefined);
    renderPage();

    fireEvent.click((await screen.findAllByTestId('revoke-admin-a6'))[0]);
    expect(screen.getByTestId('revoke-admin-dialog')).toHaveTextContent('Rita');
    expect(revokeAdmin).not.toHaveBeenCalled();
    await confirmWith('revoke-admin', 'my-secret');

    expect(await screen.findByTestId('admin-notice')).toHaveTextContent(
      'révoqué',
    );
    expect(revokeAdmin).toHaveBeenCalledWith('a6', 'my-secret');
    expect(screen.queryByTestId('revoke-admin-dialog')).not.toBeInTheDocument();
  });

  it('shows the server message when the revocation is refused', async () => {
    vi.mocked(revokeAdmin).mockRejectedValue({
      errorCode: 'SUPER_ADMIN_REQUIRED',
      userMessage: 'Action réservée aux super administrateurs.',
    });
    renderPage();

    fireEvent.click((await screen.findAllByTestId('revoke-admin-a6'))[0]);
    await confirmWith('revoke-admin', 'my-secret');

    expect(await screen.findByTestId('revoke-admin-error')).toHaveTextContent(
      'Action réservée aux super administrateurs.',
    );
  });
});
