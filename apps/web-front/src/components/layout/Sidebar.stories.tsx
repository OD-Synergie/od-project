import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Role } from '@typings/auth';
import {
  MockProviders,
  mockAuthValue,
  mockUser,
} from '../../../.storybook/decorators';
import { Sidebar } from './Sidebar';

/**
 * Composant desktop/tablette dans l'app (masqué en mobile par le shell —
 * cf. `App.tsx`, `Sidebar` n'est rendu qu'à partir de `lg`). Toutes les
 * viewports restent accessibles ici pour inspecter le composant isolément.
 */
const meta: Meta<typeof Sidebar> = {
  title: 'Layout/Sidebar',
  component: Sidebar,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
  globals: { viewport: { value: 'desktop', isRotated: false } },
};
export default meta;

type Story = StoryObj<typeof Sidebar>;

export const OpenUserMenu: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.USER }),
      })}
    >
      <Sidebar />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('sidebar-menu-item-home'),
    ).toBeInTheDocument();
    await expect(
      canvas.getByTestId('sidebar-menu-item-mes-infos'),
    ).toBeInTheDocument();
  },
};

export const OpenAdminMenu: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.ADMIN, userInfos: undefined }),
      })}
    >
      <Sidebar />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('sidebar-menu-item-administrateurs'),
    ).toBeInTheDocument();
  },
};

/** Sidebar repliée : seul le bouton burger est visible. */
export const Collapsed: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.USER }),
      })}
      sidebarInitiallyOpen={false}
    >
      <Sidebar />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('sidebar-burger-button'),
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByTestId('sidebar-burger-button'));
    await expect(canvas.getByTestId('sidebar-drawer')).toBeInTheDocument();
  },
};
