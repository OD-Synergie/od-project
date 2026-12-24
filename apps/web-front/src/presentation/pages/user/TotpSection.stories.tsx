import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { TotpSection } from './TotpSection';

/**
 * Section « Application d'authentification » de « Mes infos » (administrateur).
 * Le remplacement demande le mot de passe et un code de l'application
 * ACTUELLE, puis affiche le nouveau QR code (étapes de TotpEnrollmentSteps).
 */
const meta: Meta<typeof TotpSection> = {
  title: 'Pages/TotpSection',
  component: TotpSection,
  tags: ['autodocs'],
  args: { onChanged: () => {} },
};
export default meta;

type Story = StoryObj<typeof TotpSection>;

export const Active: Story = {
  args: { method: 'TOTP' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('totp-status')).toHaveTextContent('Active');
    await expect(canvas.getByTestId('replace-totp-button')).toBeInTheDocument();
  },
};

/** Remplacement : dialogue sur la première étape (mot de passe + code actuel). */
export const Replacing: Story = {
  args: { method: 'TOTP' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('replace-totp-button'));
    const page = within(canvasElement.ownerDocument.body);
    await expect(page.getByTestId('totp-replace-dialog')).toBeInTheDocument();
    await expect(page.getByTestId('totp-password-input')).toBeInTheDocument();
    // Ce qui distingue un remplacement d'une activation : le code de
    // l'application ACTUELLE est demandé.
    await expect(
      page.getByTestId('totp-current-code-input'),
    ).toBeInTheDocument();
  },
};

/** Application pas encore activée (cas transitoire : l'activation se fait sur /totp-setup). */
export const ToEnroll: Story = {
  args: { method: 'EMAIL' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('totp-status'),
    ).toHaveTextContent('À activer');
  },
};
