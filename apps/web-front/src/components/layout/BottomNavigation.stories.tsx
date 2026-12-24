import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Role } from '@typings/auth';
import {
  MockProviders,
  mockAuthValue,
  mockUser,
} from '../../../.storybook/decorators';
import { BottomNavigation } from './BottomNavigation';

/** Composant mobile-only (`flex md:hidden`) — viewport verrouillée en mobile. */
const meta: Meta<typeof BottomNavigation> = {
  title: 'Layout/BottomNavigation',
  component: BottomNavigation,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
  globals: { viewport: { value: 'mobile', isRotated: false } },
};
export default meta;

type Story = StoryObj<typeof BottomNavigation>;

export const UserMenu: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.USER }),
      })}
    >
      <BottomNavigation />
    </MockProviders>
  ),
};

export const AdminMenuOpen: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({
        isAuthenticated: true,
        user: mockUser({ role: Role.ADMIN, userInfos: undefined }),
      })}
    >
      <BottomNavigation />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('bottom-nav-menu'));
    await expect(canvas.getByTestId('bottom-nav-logout')).toBeInTheDocument();
  },
};
