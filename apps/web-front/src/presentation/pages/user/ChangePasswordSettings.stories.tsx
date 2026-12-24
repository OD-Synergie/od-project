import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { ChangePasswordSettings } from './ChangePasswordSettings';

/** Carte « Mot de passe » de la page « Mes infos ». */
const meta: Meta<typeof ChangePasswordSettings> = {
  title: 'Pages/ChangePasswordSettings',
  component: ChangePasswordSettings,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof ChangePasswordSettings>;

export const Default: Story = {};

export const Invalid: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('change-password-newPassword-input'),
      'faible',
    );
    await userEvent.click(canvas.getByTestId('change-password-submit'));
    await expect(
      canvas.getByTestId('change-password-newPassword-error'),
    ).toBeInTheDocument();
  },
};
