import React, { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { api } from '@api/axios';
import { withMockProviders } from '../../../.storybook/decorators';
import { LoginForm } from './LoginForm';

const VALID_PASSWORD = 'Abcdef1!ghij';

/**
 * Simule le back renvoyant `errorCode: 'LOGIN_RECOVERY_REQUIRED'` sur
 * `POST /auth/login` (compte bloqué après trop d'échecs de mot de passe,
 * cf. @od-project/nest-login-recovery) — bascule le formulaire sur la saisie
 * du code de récupération envoyé par email. Même technique d'interception
 * axios que ResetPasswordForm.stories.tsx (pas d'infra de mock réseau dans
 * ce projet).
 */
function WithMockedRecoveryRequired() {
  useEffect(() => {
    const id = api.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error.config?.url?.includes('/auth/login')) {
          return Promise.reject({
            ...error,
            errorCode: 'LOGIN_RECOVERY_REQUIRED',
            userMessage:
              'Trop de tentatives échouées. Un code de connexion vous a été envoyé par email.',
          });
        }
        return Promise.reject(error);
      },
    );
    return () => api.interceptors.response.eject(id);
  }, []);

  return <LoginForm />;
}

const meta: Meta<typeof LoginForm> = {
  title: 'Forms/LoginForm',
  component: LoginForm,
  tags: ['autodocs'],
  decorators: [withMockProviders],
  // Requis par le framework pour mocker `useRouter`/`usePathname` de
  // `next/navigation` (App Router) — sans ça, `useRouter()` throw
  // "invariant expected app router to be mounted".
  parameters: { nextjs: { appDirectory: true } },
};
export default meta;

type Story = StoryObj<typeof LoginForm>;

export const Default: Story = {};

export const RecoveryCodeRequired: Story = {
  render: () => <WithMockedRecoveryRequired />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByTestId('login-email-input'),
      'user@example.com',
    );
    await userEvent.type(
      canvas.getByTestId('login-password-input'),
      VALID_PASSWORD,
    );
    await userEvent.click(canvas.getByTestId('login-submit-button'));
    await expect(
      canvas.getByTestId('login-recovery-code-form'),
    ).toBeInTheDocument();
    await expect(
      canvas.getByTestId('login-recovery-required-alert'),
    ).toBeInTheDocument();
  },
};
