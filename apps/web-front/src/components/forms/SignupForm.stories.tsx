import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { SignupForm } from './SignupForm';

const VALID_PASSWORD = 'Abcdef1!ghij';

async function fillValid(canvas: ReturnType<typeof within>) {
  await userEvent.type(canvas.getByTestId('signup-firstname-input'), 'Ada');
  await userEvent.type(canvas.getByTestId('signup-lastname-input'), 'Lovelace');
  await userEvent.click(canvas.getByTestId('signup-gender-female'));
  await userEvent.type(
    canvas.getByTestId('signup-birthdate-input'),
    '1995-06-15',
  );
  await userEvent.type(
    canvas.getByTestId('signup-email-input'),
    'ada@example.com',
  );
  await userEvent.type(
    canvas.getByTestId('signup-password-input'),
    VALID_PASSWORD,
  );
}

const meta: Meta<typeof SignupForm> = {
  title: 'Forms/SignupForm',
  component: SignupForm,
  tags: ['autodocs'],
  // useRouter() est appelé inconditionnellement (redirection post-signup).
  parameters: { nextjs: { appDirectory: true } },
};
export default meta;

type Story = StoryObj<typeof SignupForm>;

export const Default: Story = {};

export const ValidationErrors: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('signup-submit-button'));
    await expect(canvas.getByText('Le prénom est requis')).toBeInTheDocument();
    await expect(canvas.getByText('Le nom est requis')).toBeInTheDocument();
    await expect(canvas.getByText('Le sexe est requis')).toBeInTheDocument();
    await expect(
      canvas.getByText('La date de naissance est requise'),
    ).toBeInTheDocument();
  },
};

export const WeakPassword: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByTestId('signup-firstname-input'), 'Ada');
    await userEvent.type(
      canvas.getByTestId('signup-lastname-input'),
      'Lovelace',
    );
    await userEvent.click(canvas.getByTestId('signup-gender-female'));
    await userEvent.type(
      canvas.getByTestId('signup-birthdate-input'),
      '1995-06-15',
    );
    await userEvent.type(
      canvas.getByTestId('signup-email-input'),
      'ada@example.com',
    );
    await userEvent.type(canvas.getByTestId('signup-password-input'), 'weak');
    await userEvent.click(canvas.getByTestId('signup-submit-button'));
    await expect(canvas.getByTestId('signup-password-input')).toHaveClass(
      'border-red-500',
    );
  },
};

/** Aucun backend dans Storybook : le POST /auth/signup échoue toujours en réseau. */
export const ServerError: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await fillValid(canvas);
    await userEvent.click(canvas.getByTestId('signup-submit-button'));
    await expect(canvas.getByTestId('signup-error-alert')).toBeInTheDocument();
  },
};
