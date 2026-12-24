import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Role } from '@typings/auth';
import {
  installApiMock,
  MockProviders,
  MockQueryClientProvider,
  mockAuthValue,
  mockUser,
} from '../../../../.storybook/decorators';
import { AdminPage } from './AdminPage';

const SAMPLE_ADMINS = [
  {
    id: 'admin-1',
    email: 'alice@example.com',
    firstName: 'Alice',
    lastName: 'Martin',
    role: Role.ADMIN,
    isBlocked: false,
    isSuperAdmin: true,
    twoFactorMethod: 'TOTP' as const,
  },
  {
    id: 'admin-2',
    email: 'bob@example.com',
    firstName: 'Bob',
    lastName: 'Durand',
    role: Role.ADMIN,
    isBlocked: true,
    twoFactorMethod: 'EMAIL' as const,
  },
  {
    id: 'admin-3',
    email: 'carla@example.com',
    firstName: 'Carla',
    lastName: 'Petit',
    role: Role.ADMIN,
    isBlocked: false,
    twoFactorMethod: 'TOTP' as const,
  },
];

/** Administrateur connecté : Alice, super admin (sa ligne n'offre aucune action). */
const SUPER_ADMIN = mockAuthValue({
  user: mockUser({
    id: 'admin-1',
    role: Role.ADMIN,
    userInfos: undefined,
    isSuperAdmin: true,
  }),
  isAuthenticated: true,
});

/** Administrateur simple : panel en lecture seule. */
const REGULAR_ADMIN = mockAuthValue({
  user: mockUser({
    id: 'admin-3',
    role: Role.ADMIN,
    userInfos: undefined,
    isSuperAdmin: false,
  }),
  isAuthenticated: true,
});

type MockConfig = {
  admins: typeof SAMPLE_ADMINS | 'error' | 'never';
  readOnly?: boolean;
};

function WithMockedApi({ admins, readOnly = false }: MockConfig) {
  // `useQuery` déclenche son fetch dans un effet enfant, qui s'exécute
  // AVANT un `useEffect` posé ici (les effets remontent des enfants vers
  // les parents) — l'intercepteur doit donc être installé pendant le rendu
  // (initialiseur paresseux de `useState`), pas dans un `useEffect`, sinon
  // la requête réelle part avant que le mock existe.
  const [cleanup] = useState(() =>
    installApiMock((error) => {
      const url = error.config?.url ?? '';
      const method = (error.config?.method ?? 'get').toLowerCase();
      if (url.includes('/admin/users') && method === 'get') {
        if (admins === 'never') return new Promise(() => {});
        if (admins === 'error') return Promise.reject(error);
        return { data: { admins }, status: 200, config: error.config };
      }
      if (url.includes('/admin/users/') && method === 'delete') {
        return { data: {}, status: 200, config: error.config };
      }
      if (url.includes('/unblock') && method === 'patch') {
        return { data: {}, status: 200, config: error.config };
      }
      return Promise.reject(error);
    }),
  );
  useEffect(() => cleanup, [cleanup]);

  return (
    <MockProviders auth={readOnly ? REGULAR_ADMIN : SUPER_ADMIN}>
      <MockQueryClientProvider>
        <AdminPage />
      </MockQueryClientProvider>
    </MockProviders>
  );
}

const meta: Meta<typeof AdminPage> = {
  title: 'Pages/AdminPage',
  component: AdminPage,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof AdminPage>;

export const Loading: Story = {
  render: () => <WithMockedApi admins="never" />,
};

export const Loaded: Story = {
  render: () => <WithMockedApi admins={SAMPLE_ADMINS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('admin-table')).toBeInTheDocument(),
    );
    // Rendu deux fois : vue mobile en cartes + vue desktop en tableau
    // (`hidden md:block` — CSS seul, les deux arbres DOM coexistent).
    await expect(canvas.getAllByTestId('admin-status-blocked')).toHaveLength(2);
  },
};

/** Admin simple : tout est visible, aucune action. */
export const ReadOnly: Story = {
  render: () => <WithMockedApi admins={SAMPLE_ADMINS} readOnly />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('admin-read-only-notice')).toBeInTheDocument(),
    );
    await expect(canvas.queryByTestId('add-admin-button')).toBeNull();
    await expect(canvas.queryAllByTestId('revoke-admin-admin-2')).toHaveLength(
      0,
    );
  },
};

/** Révocation : confirmation avant la suppression du compte. */
export const RevokeConfirmation: Story = {
  render: () => <WithMockedApi admins={SAMPLE_ADMINS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('admin-table')).toBeInTheDocument(),
    );
    await userEvent.click(canvas.getAllByTestId('revoke-admin-admin-2')[0]);
    await expect(canvas.getByTestId('revoke-admin-dialog')).toBeInTheDocument();
  },
};

export const Empty: Story = {
  render: () => <WithMockedApi admins={[]} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Le message "Aucun administrateur trouvé" apparaît deux fois (vue
    // mobile en cartes + vue desktop en tableau, cf. `hidden md:block` —
    // les deux arbres DOM coexistent, seul le CSS bascule).
    await waitFor(() =>
      expect(canvas.getAllByText('Aucun administrateur trouvé')).toHaveLength(
        2,
      ),
    );
  },
};

export const LoadError: Story = {
  render: () => <WithMockedApi admins="error" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('admin-error-alert')).toBeInTheDocument(),
    );
  },
};

export const CreateDialogValidationError: Story = {
  render: () => <WithMockedApi admins={SAMPLE_ADMINS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('admin-table')).toBeInTheDocument(),
    );
    await userEvent.click(canvas.getByTestId('add-admin-button'));
    await expect(canvas.getByTestId('create-admin-dialog')).toBeInTheDocument();
    await userEvent.click(canvas.getByTestId('submit-admin-button'));
    await expect(canvas.getByTestId('admin-firstname-input')).toHaveClass(
      'border-red-500',
    );
  },
};
