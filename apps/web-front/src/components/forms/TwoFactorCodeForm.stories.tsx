import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { TwoFactorCodeForm } from './TwoFactorCodeForm';

/**
 * Seconde étape de la connexion (code reçu par mail, ou application
 * d'authentification pour un administrateur en TOTP). Sans backend dans
 * Storybook, la saisie échoue sur une erreur réseau : les histoires montrent
 * l'écran et la validation locale du code.
 */
const meta: Meta<typeof TwoFactorCodeForm> = {
  title: 'Forms/TwoFactorCodeForm',
  component: TwoFactorCodeForm,
  tags: ['autodocs'],
  args: {
    challengeToken: 'challenge-token',
    method: 'EMAIL',
    onSuccess: async () => {},
    onRestart: () => {},
    onRecoveryRequired: () => {},
  },
};
export default meta;

type Story = StoryObj<typeof TwoFactorCodeForm>;

export const Default: Story = {};

export const MalformedCode: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByTestId('two-factor-code-input'), '12a');
    await userEvent.click(canvas.getByTestId('two-factor-submit-button'));
    await expect(canvas.getByTestId('two-factor-error')).toBeInTheDocument();
  },
};

/** Administrateur en TOTP : pas de renvoi, code de l'application seulement. */
export const AuthenticatorApp: Story = { args: { method: 'TOTP' } };
