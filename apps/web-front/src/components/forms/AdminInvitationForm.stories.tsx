import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { AdminInvitationForm } from './AdminInvitationForm';

/**
 * Activation d'un compte administrateur : saisie du code reçu par mail (lien
 * `/admin-invitation#email=…`). L'étape suivante (choix du mot de passe) a sa
 * propre story, `ResetPasswordForm`.
 */
const meta: Meta<typeof AdminInvitationForm> = {
  title: 'Forms/AdminInvitationForm',
  component: AdminInvitationForm,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
  args: { email: 'nouvel.admin@example.com' },
};
export default meta;

type Story = StoryObj<typeof AdminInvitationForm>;

export const CodeStep: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('admin-invitation-code-input'),
    ).toBeInTheDocument();
    await expect(
      canvas.getByTestId('admin-invitation-submit-button'),
    ).toBeInTheDocument();
    await expect(
      canvas.getByTestId('admin-invitation-resend-button'),
    ).toBeInTheDocument();
  },
};
