import React, { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { api } from '@api/axios';
import { ResetPasswordForm } from './ResetPasswordForm';

const VALID_PASSWORD = 'Abcdef1!ghij';

/**
 * Aucun backend n'est disponible dans Storybook : `POST /auth/reset-password`
 * échoue toujours en réseau. Pour démontrer l'état "succès" sans mocker le
 * module API (pas d'infra de mock réseau dans ce projet, cf. README), on
 * intercepte la réponse au niveau de l'instance axios partagée et on la
 * transforme en succès synthétique — la même instance (`@api/axios`) que
 * celle réellement utilisée par le composant.
 */
function WithMockedSuccess({ token }: { token: string }) {
  useEffect(() => {
    const id = api.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error.config?.url?.includes('/auth/reset-password')) {
          return {
            data: {},
            status: 200,
            statusText: 'OK',
            headers: {},
            config: error.config,
          };
        }
        return Promise.reject(error);
      },
    );
    return () => api.interceptors.response.eject(id);
  }, []);

  return <ResetPasswordForm token={token} />;
}

const meta: Meta<typeof ResetPasswordForm> = {
  title: 'Forms/ResetPasswordForm',
  component: ResetPasswordForm,
  tags: ['autodocs'],
  args: { token: 'a'.repeat(64) },
};
export default meta;

type Story = StoryObj<typeof ResetPasswordForm>;

export const Default: Story = {};

export const ValidationError: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('reset-password-new-input'),
      'weak',
    );
    await userEvent.type(
      canvas.getByTestId('reset-password-confirm-input'),
      'weak',
    );
    await userEvent.click(canvas.getByTestId('reset-password-submit-button'));
    await expect(canvas.getByTestId('reset-password-new-input')).toHaveClass(
      'border-red-500',
    );
  },
};

export const PasswordMismatch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('reset-password-new-input'),
      VALID_PASSWORD,
    );
    await userEvent.type(
      canvas.getByTestId('reset-password-confirm-input'),
      `${VALID_PASSWORD}x`,
    );
    await userEvent.click(canvas.getByTestId('reset-password-submit-button'));
    await expect(canvas.getByText(/ne correspondent pas/i)).toBeInTheDocument();
  },
};

/** Token invalide/expiré : le back rejette, le composant affiche l'alerte d'erreur. */
export const ServerError: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('reset-password-new-input'),
      VALID_PASSWORD,
    );
    await userEvent.type(
      canvas.getByTestId('reset-password-confirm-input'),
      VALID_PASSWORD,
    );
    await userEvent.click(canvas.getByTestId('reset-password-submit-button'));
    await expect(
      canvas.getByTestId('reset-password-error-alert'),
    ).toBeInTheDocument();
  },
};

export const Success: Story = {
  render: (args) => <WithMockedSuccess token={args.token} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('reset-password-new-input'),
      VALID_PASSWORD,
    );
    await userEvent.type(
      canvas.getByTestId('reset-password-confirm-input'),
      VALID_PASSWORD,
    );
    await userEvent.click(canvas.getByTestId('reset-password-submit-button'));
    await expect(
      canvas.getByTestId('reset-password-success'),
    ).toBeInTheDocument();
  },
};
