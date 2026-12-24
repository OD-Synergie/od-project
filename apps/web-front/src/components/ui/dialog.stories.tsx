import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { Button } from './button';
import { Dialog } from './dialog';

const meta: Meta<typeof Dialog> = {
  title: 'UI/Dialog',
  component: Dialog,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof Dialog>;

export const Default: Story = {
  render: () => (
    <Dialog title="Confirmer l'action" data-testid="story-dialog">
      <p className="text-sm text-muted-foreground mb-4">
        Cette action est irréversible.
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline">Annuler</Button>
        <Button variant="destructive">Confirmer</Button>
      </div>
    </Dialog>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(
      canvas.getByRole('dialog', { name: "Confirmer l'action" }),
    ).toBeInTheDocument();
  },
};

/**
 * Contenu plus haut que l'écran (viewport mobile) : la carte s'arrête à 90 %
 * de la hauteur et son contenu défile, les boutons restent atteignables.
 */
export const LongContent: Story = {
  render: () => (
    <Dialog title="Contenu long" data-testid="story-dialog">
      {Array.from({ length: 30 }, (_, i) => (
        <p key={i} className="text-sm mb-2">
          Paragraphe {i + 1} : texte de démonstration du défilement.
        </p>
      ))}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline">Annuler</Button>
        <Button>Valider</Button>
      </div>
    </Dialog>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByTestId('story-dialog')).toHaveClass(
      'max-h-[90vh]',
      'overflow-y-auto',
    );
  },
};
