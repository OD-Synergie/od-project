import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { Role } from '@typings/auth';
import {
  MockProviders,
  mockAuthValue,
  mockUser,
} from '../../../../.storybook/decorators';
import { TotpSetupPage } from './TotpSetupPage';

/** Administrateur qui doit activer son application d'authentification. */
const ADMIN_TO_ENROLL = mockAuthValue({
  user: mockUser({
    id: 'admin-1',
    role: Role.ADMIN,
    userInfos: undefined,
    totpEnrollmentRequired: true,
  }),
  isAuthenticated: true,
});

const meta: Meta<typeof TotpSetupPage> = {
  title: 'Pages/TotpSetupPage',
  component: TotpSetupPage,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
  render: () => (
    <MockProviders auth={ADMIN_TO_ENROLL}>
      <TotpSetupPage />
    </MockProviders>
  ),
};
export default meta;

type Story = StoryObj<typeof TotpSetupPage>;

/** Activation obligatoire : d'abord le mot de passe, sans « Annuler ». */
export const PasswordStep: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('totp-password-input')).toBeInTheDocument();
    await expect(
      canvas.queryByTestId('totp-password-cancel-button'),
    ).toBeNull();
  },
};
