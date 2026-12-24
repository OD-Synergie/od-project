import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Alert, AlertDescription } from './alert';

const meta: Meta<typeof Alert> = {
  title: 'UI/Alert',
  component: Alert,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof Alert>;

export const Default: Story = {
  render: () => (
    <Alert>
      <AlertDescription>
        Information importante pour l'utilisateur.
      </AlertDescription>
    </Alert>
  ),
};

export const Destructive: Story = {
  render: () => (
    <Alert variant="destructive">
      <AlertDescription>
        Une erreur est survenue. Veuillez réessayer.
      </AlertDescription>
    </Alert>
  ),
};
