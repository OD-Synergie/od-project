import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Card, CardContent } from './card';
import { Button } from './button';
import { Separator } from './separator';

const meta: Meta<typeof Card> = {
  title: 'UI/Card',
  component: Card,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof Card>;

export const Default: Story = {
  render: () => (
    <Card className="max-w-md">
      <CardContent className="p-6">
        <h3 className="text-lg font-semibold mb-2">Titre de la carte</h3>
        <p className="text-sm text-muted-foreground">
          Contenu de la carte avec des informations.
        </p>
      </CardContent>
    </Card>
  ),
};

export const WithActions: Story = {
  render: () => (
    <Card className="max-w-md">
      <CardContent className="p-6">
        <h3 className="text-lg font-semibold mb-2">Confirmer l'action</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Êtes-vous sûr de vouloir continuer ?
        </p>
        <Separator className="mb-4" />
        <div className="flex justify-end gap-2">
          <Button variant="outline">Annuler</Button>
          <Button>Confirmer</Button>
        </div>
      </CardContent>
    </Card>
  ),
};

export const Destructive: Story = {
  render: () => (
    <Card className="max-w-md border-destructive">
      <CardContent className="p-6">
        <h3 className="text-lg font-semibold mb-2">Zone de danger</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Cette action est irréversible.
        </p>
        <Button variant="destructive">Supprimer</Button>
      </CardContent>
    </Card>
  ),
};
