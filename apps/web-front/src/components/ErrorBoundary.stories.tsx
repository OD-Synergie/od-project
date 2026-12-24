import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactElement } from 'react';
import { expect, within } from 'storybook/test';
import { ErrorBoundary } from './ErrorBoundary';

function Broken(): ReactElement {
  throw new Error('Erreur de rendu simulée pour la story');
}

const meta: Meta<typeof ErrorBoundary> = {
  title: 'Components/ErrorBoundary',
  component: ErrorBoundary,
  tags: ['autodocs'],
  parameters: {
    // Le crash simulé est volontaire — évite que Storybook remonte
    // l'erreur React comme un vrai bug de la story.
    react: {
      rootOptions: { onCaughtError: () => {}, onUncaughtError: () => {} },
    },
  },
};
export default meta;

type Story = StoryObj<typeof ErrorBoundary>;

export const NoError: Story = {
  args: {
    children: (
      <p data-testid="error-boundary-child">Contenu normal, aucune erreur.</p>
    ),
  },
};

export const Crashed: Story = {
  render: () => (
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('Une erreur inattendue est survenue'),
    ).toBeInTheDocument();
  },
};
