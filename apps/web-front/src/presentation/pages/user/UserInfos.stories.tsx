import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Gender, Role } from '@typings/auth';
import {
  installApiMock,
  MockProviders,
  MockQueryClientProvider,
} from '../../../../.storybook/decorators';
import { UserInfos } from './UserInfos';

const SAMPLE_USER = {
  id: 'user-1',
  email: 'jane@example.com',
  firstName: 'Jane',
  lastName: 'Doe',
  role: Role.USER,
  userInfos: {
    userId: 'user-1',
    gender: Gender.FEMALE,
    birthdate: '1995-06-15',
    rgpdConsent: true,
  },
};

type Mode =
  'loaded' | 'loadedNoUserInfos' | 'error' | 'never' | 'wrongPassword';

function WithMockedApi({ mode }: { mode: Mode }) {
  // `getMyInfos()` (src/infrastructure/api/users.api.ts) appelle en réalité
  // `GET /auth/me` et enveloppe le
  // résultat dans `{ user }` — c'est cet endpoint qu'il faut intercepter.
  // Installation pendant le rendu (initialiseur paresseux de `useState`),
  // pas dans un `useEffect` : `useQuery` déclenche son fetch dans un effet
  // enfant qui s'exécute avant un effet posé ici (les effets remontent des
  // enfants vers les parents), donc un `useEffect` arriverait trop tard.
  const [cleanup] = useState(() =>
    installApiMock((error) => {
      const url = error.config?.url ?? '';
      const method = (error.config?.method ?? 'get').toLowerCase();
      // Suppression refusée : le back renvoie 400 + errorCode INVALID_PASSWORD
      // (l'intercepteur axios réel expose `errorCode` et `userMessage`).
      if (mode === 'wrongPassword' && method === 'delete') {
        return Promise.reject({
          errorCode: 'INVALID_PASSWORD',
          userMessage: 'Mot de passe incorrect',
        });
      }
      if (url.includes('/auth/me') && method === 'get') {
        if (mode === 'never') return new Promise(() => {});
        if (mode === 'error') return Promise.reject(error);
        const user =
          mode === 'loadedNoUserInfos'
            ? { ...SAMPLE_USER, userInfos: undefined }
            : SAMPLE_USER;
        return { data: { user }, status: 200, config: error.config };
      }
      return Promise.reject(error);
    }),
  );
  useEffect(() => cleanup, [cleanup]);

  return (
    <MockProviders
      auth={{
        user: SAMPLE_USER,
        loading: false,
        isAuthenticated: true,
        unavailable: false,
        logout: async () => {},
        refresh: async () => null,
      }}
    >
      <MockQueryClientProvider>
        <UserInfos />
      </MockQueryClientProvider>
    </MockProviders>
  );
}

const meta: Meta<typeof UserInfos> = {
  title: 'Pages/UserInfos',
  component: UserInfos,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof UserInfos>;

export const Loading: Story = {
  render: () => <WithMockedApi mode="never" />,
};

export const Loaded: Story = {
  render: () => <WithMockedApi mode="loaded" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('userinfos-page')).toBeInTheDocument(),
    );
    await expect(canvas.getByTestId('user-gender')).toBeInTheDocument();
  },
};

/** Un ADMIN n'a pas de `userInfos` (genre/année de naissance) — bloc conditionnel masqué. */
export const LoadedWithoutUserInfos: Story = {
  render: () => <WithMockedApi mode="loadedNoUserInfos" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('userinfos-page')).toBeInTheDocument(),
    );
    await expect(canvas.queryByTestId('user-gender')).not.toBeInTheDocument();
  },
};

export const LoadError: Story = {
  render: () => <WithMockedApi mode="error" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('error-alert')).toBeInTheDocument(),
    );
  },
};

export const DeleteConfirmationDialog: Story = {
  render: () => <WithMockedApi mode="loaded" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('userinfos-page')).toBeInTheDocument(),
    );
    await userEvent.click(canvas.getByTestId('delete-account-button'));
    await expect(
      canvas.getByTestId('delete-confirmation-dialog'),
    ).toBeInTheDocument();
    await expect(
      canvas.getByTestId('delete-password-input'),
    ).toBeInTheDocument();
  },
};

/** Mot de passe incorrect : l'erreur s'affiche dans le dialogue, qui reste ouvert. */
export const DeleteWrongPassword: Story = {
  render: () => <WithMockedApi mode="wrongPassword" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('userinfos-page')).toBeInTheDocument(),
    );
    await userEvent.click(canvas.getByTestId('delete-account-button'));
    await expect(canvas.getByTestId('confirm-delete-button')).toBeDisabled();
    await userEvent.type(
      canvas.getByTestId('delete-password-input'),
      'Mauvais-mdp-1!',
    );
    await userEvent.click(canvas.getByTestId('confirm-delete-button'));
    await waitFor(() =>
      expect(canvas.getByTestId('delete-error')).toHaveTextContent(
        'Mot de passe incorrect',
      ),
    );
    await expect(
      canvas.getByTestId('delete-confirmation-dialog'),
    ).toBeInTheDocument();
  },
};
