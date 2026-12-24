import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { Role } from '@typings/auth';
import {
  MockProviders,
  mockAuthValue,
  mockUser,
} from '../../../.storybook/decorators';
import { Header } from './Header';

const meta: Meta<typeof Header> = {
  title: 'Layout/Header',
  component: Header,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
  // Desktop par défaut : les actions (Déconnexion) n'apparaissent qu'à
  // partir de `md` (`hidden md:flex`) ; les boutons Connexion/Inscription du
  // visiteur s'affichent à toutes les largeurs.
  globals: { viewport: { value: 'desktop', isRotated: false } },
};
export default meta;

type Story = StoryObj<typeof Header>;

export const LoggedOut: Story = {
  render: () => (
    <MockProviders>
      <Header />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('header-login-button')).toHaveTextContent(
      'Connexion',
    );
    await expect(canvas.getByTestId('header-signup-button')).toHaveTextContent(
      'Inscription',
    );
  },
};

export const LoggedOutMobile: Story = {
  globals: { viewport: { value: 'mobile', isRotated: false } },
  render: () => (
    <MockProviders>
      <Header />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('header-login-button')).toBeInTheDocument();
    await expect(
      canvas.getByTestId('header-signup-button'),
    ).toBeInTheDocument();
  },
};

// Session en cours de résolution : pas de boutons (évite de les montrer à un
// utilisateur déjà connecté).
export const SessionLoading: Story = {
  render: () => (
    <MockProviders auth={mockAuthValue({ loading: true })}>
      <Header />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByTestId('header-login-button'),
    ).not.toBeInTheDocument();
  },
};

export const LoggedInUser: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.USER }),
      })}
    >
      <Header />
    </MockProviders>
  ),
};

export const LoggedInAdmin: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.ADMIN, userInfos: undefined }),
      })}
    >
      <Header />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('logout-button')).toBeInTheDocument();
  },
};
