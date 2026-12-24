import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { ForgotPasswordForm } from './ForgotPasswordForm';

/**
 * Le back répond de façon identique (anti-énumération) que l'email existe ou
 * non, et le composant affiche la même confirmation même si l'appel réseau
 * échoue (aucun backend dans Storybook) — la story `Submitted` fonctionne
 * donc sans avoir besoin de mocker l'API.
 */
const meta: Meta<typeof ForgotPasswordForm> = {
  title: 'Forms/ForgotPasswordForm',
  component: ForgotPasswordForm,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof ForgotPasswordForm>;

export const Default: Story = {};

export const ValidationError: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('forgot-password-email-input'),
      'not-an-email',
    );
    await userEvent.click(canvas.getByTestId('forgot-password-submit-button'));
    // Sélecteur précis : `/email/i` matche à la fois le label "Email" et
    // le message d'erreur ("...d'email invalide"), ambigu par intermittence
    // selon le timing du re-render.
    await expect(
      canvas.getByText("Format d'email invalide"),
    ).toBeInTheDocument();
  },
};

export const Submitted: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('forgot-password-email-input'),
      'user@example.com',
    );
    await userEvent.click(canvas.getByTestId('forgot-password-submit-button'));
    await expect(
      canvas.getByTestId('forgot-password-confirmation'),
    ).toBeInTheDocument();
  },
};
