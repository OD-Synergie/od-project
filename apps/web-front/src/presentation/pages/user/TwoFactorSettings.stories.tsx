import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { TwoFactorSettings } from './TwoFactorSettings';

/** Carte « Double authentification » de la page « Mes infos ». */
const meta: Meta<typeof TwoFactorSettings> = {
  title: 'Pages/TwoFactorSettings',
  component: TwoFactorSettings,
  tags: ['autodocs'],
  args: { enabled: false, mandatory: false, onChanged: () => {} },
};
export default meta;

type Story = StoryObj<typeof TwoFactorSettings>;

export const Disabled: Story = {};

export const Enabled: Story = { args: { enabled: true } };

/** Administrateur : obligatoire, choix verrouillé. */
export const MandatoryForAdmin: Story = {
  args: { enabled: true, mandatory: true },
};

/** Administrateur avec son application d'authentification (remplaçable). */
export const AdminWithAuthenticatorApp: Story = {
  args: {
    enabled: true,
    mandatory: true,
    method: 'TOTP',
  },
};

/** Désactiver ouvre la confirmation par mot de passe. */
export const DisableAsksForPassword: Story = {
  args: { enabled: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('two-factor-disabled-radio'));
    await expect(
      canvas.getByTestId('two-factor-disable-dialog'),
    ).toBeInTheDocument();
  },
};
