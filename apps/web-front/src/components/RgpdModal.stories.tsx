import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor, within } from 'storybook/test';
import { Role } from '@typings/auth';
import {
  MockProviders,
  mockAuthValue,
  mockUser,
} from '../../.storybook/decorators';
import RgpdModal from './RgpdModal';

/** Utilisateur connecté qui n'a pas encore donné son consentement. */
const WITHOUT_CONSENT = mockAuthValue({
  user: mockUser({
    userInfos: {
      ...mockUser().userInfos!,
      rgpdConsent: false,
    },
  }),
  isAuthenticated: true,
});

/** Administrateur : jamais concerné par le bandeau. */
const ADMIN = mockAuthValue({
  user: mockUser({ role: Role.ADMIN, userInfos: undefined }),
  isAuthenticated: true,
});

const meta: Meta<typeof RgpdModal> = {
  title: 'Components/RgpdModal',
  component: RgpdModal,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof RgpdModal>;

/** Bandeau du bas, affiché une demi-seconde après le chargement. */
export const NotYetConsented: Story = {
  render: () => (
    <MockProviders auth={WITHOUT_CONSENT}>
      <RgpdModal />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('rgpd-modal')).toBeInTheDocument(),
    );
    await expect(canvas.getByTestId('rgpd-accept-button')).toBeInTheDocument();
  },
};

/** Consentement déjà donné : rien ne s'affiche. */
export const AlreadyConsented: Story = {
  render: () => (
    <MockProviders
      auth={mockAuthValue({ user: mockUser(), isAuthenticated: true })}
    >
      <RgpdModal />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await expect(within(canvasElement).queryByTestId('rgpd-modal')).toBeNull();
  },
};

/** Administrateur : jamais de bandeau. */
export const Admin: Story = {
  render: () => (
    <MockProviders auth={ADMIN}>
      <RgpdModal />
    </MockProviders>
  ),
  play: async ({ canvasElement }) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await expect(within(canvasElement).queryByTestId('rgpd-modal')).toBeNull();
  },
};
