import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor, within } from 'storybook/test';
import { VerifyEmail } from './VerifyEmail';

/**
 * Page de saisie du code de vérification. L'adresse arrive par le fragment
 * d'URL (`/verify-email#email=…`, posé par l'inscription ou le lien du mail) :
 * la story pose le fragment avant le premier rendu.
 */
function WithHash({ hash }: { hash: string }) {
  useState(() => {
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}${hash}`,
    );
    return null;
  });
  return <VerifyEmail />;
}

const meta: Meta<typeof VerifyEmail> = {
  title: 'Pages/VerifyEmail',
  component: VerifyEmail,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
};
export default meta;

type Story = StoryObj<typeof VerifyEmail>;

/**
 * Arrivée depuis l'inscription ou le lien du mail : l'adresse est citée dans
 * le message et le champ email n'est pas affiché, seul le code est demandé.
 */
export const FromSignup: Story = {
  render: () => <WithHash hash="#email=alice@example.com" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('verify-email-info')).toHaveTextContent(
        'envoyé à alice@example.com',
      ),
    );
    await expect(canvas.queryByTestId('verify-email-email-input')).toBeNull();
    await expect(
      canvas.getByTestId('verify-email-code-input'),
    ).toBeInTheDocument();
  },
};

/**
 * Arrivée sans adresse (page ouverte directement) : la personne saisit son
 * email avec le code. Le champ apparaît une fois le fragment lu, après le
 * premier rendu.
 */
export const WithoutEmail: Story = {
  render: () => <WithHash hash="" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('verify-email-email-input')).toHaveValue(''),
    );
    await expect(canvas.getByTestId('verify-email-info')).toHaveTextContent(
      'Saisissez votre email',
    );
  },
};
