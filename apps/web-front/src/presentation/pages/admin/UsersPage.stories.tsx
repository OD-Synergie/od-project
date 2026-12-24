import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor, within } from 'storybook/test';
import { Role } from '@typings/auth';
import type { UserSummary } from '@api/users.api';
import {
  installApiMock,
  MockQueryClientProvider,
} from '../../../../.storybook/decorators';
import { UsersPage } from './UsersPage';

const SAMPLE_USERS: UserSummary[] = [
  {
    id: 'u1',
    email: 'alice@example.com',
    firstName: 'Alice',
    lastName: 'Martin',
    role: Role.USER,
    isBlocked: false,
  },
  {
    id: 'u2',
    email: 'bob.avec.une.adresse.tres.longue@exemple-de-domaine.fr',
    firstName: 'Bob',
    lastName: 'Durand',
    role: Role.USER,
    isBlocked: true,
  },
  {
    id: 'a1',
    email: 'carla@example.com',
    firstName: 'Carla',
    lastName: 'Petit',
    role: Role.ADMIN,
    isBlocked: false,
  },
];

type Users = UserSummary[] | 'error' | 'never';

function WithMockedApi({ users }: { users: Users }) {
  // Installé pendant le rendu, avant le fetch de `useQuery` (cf. AdminPage.stories).
  const [cleanup] = useState(() =>
    installApiMock((error) => {
      const url = error.config?.url ?? '';
      const method = (error.config?.method ?? 'get').toLowerCase();
      if (url === '/users' && method === 'get') {
        if (users === 'never') return new Promise(() => {});
        if (users === 'error') return Promise.reject(error);
        const data = { users, total: users.length, page: 1, pageSize: 50 };
        return { data, status: 200, config: error.config };
      }
      if (url.includes('/unblock') && method === 'patch') {
        return { data: {}, status: 200, config: error.config };
      }
      return Promise.reject(error);
    }),
  );
  useEffect(() => cleanup, [cleanup]);

  return (
    <MockQueryClientProvider>
      <UsersPage />
    </MockQueryClientProvider>
  );
}

const meta: Meta<typeof UsersPage> = {
  title: 'Pages/UsersPage',
  component: UsersPage,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof UsersPage>;

export const Loading: Story = {
  render: () => <WithMockedApi users="never" />,
};

/**
 * Cartes en viewport mobile, tableau à partir de la tablette : changer de
 * viewport dans la barre d'outils pour comparer.
 */
export const Loaded: Story = {
  render: () => <WithMockedApi users={SAMPLE_USERS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('users-table')).toBeInTheDocument(),
    );
    await expect(canvas.getByTestId('user-card-u2')).toBeInTheDocument();
    await expect(
      canvas.getByTestId('unblock-user-card-u2'),
    ).toBeInTheDocument();
  },
};

export const Empty: Story = {
  render: () => <WithMockedApi users={[]} />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(
        within(canvasElement).getByTestId('users-empty'),
      ).toBeInTheDocument(),
    );
  },
};

export const LoadError: Story = {
  render: () => <WithMockedApi users="error" />,
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(
        within(canvasElement).getByTestId('users-error-alert'),
      ).toBeInTheDocument(),
    );
  },
};
