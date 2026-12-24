import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from './button';
import { Plus, Loader2 } from 'lucide-react';

const meta: Meta<typeof Button> = {
  title: 'UI/Button',
  component: Button,
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: [
        'default',
        'destructive',
        'outline',
        'secondary',
        'ghost',
        'link',
      ],
    },
    size: {
      control: 'select',
      options: ['default', 'sm', 'lg', 'icon'],
    },
  },
};
export default meta;

type Story = StoryObj<typeof Button>;

export const Default: Story = {
  args: { children: 'Button' },
};

export const Outline: Story = {
  args: { variant: 'outline', children: 'Outline' },
};

export const Destructive: Story = {
  args: { variant: 'destructive', children: 'Supprimer' },
};

export const Ghost: Story = {
  args: { variant: 'ghost', children: 'Ghost' },
};

export const Small: Story = {
  args: { size: 'sm', children: 'Petit' },
};

export const Large: Story = {
  args: { size: 'lg', children: 'Grand' },
};

export const WithIcon: Story = {
  render: () => (
    <Button>
      <Plus className="mr-2 h-4 w-4" />
      Ajouter
    </Button>
  ),
};

export const Loading: Story = {
  render: () => (
    <Button disabled>
      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      Chargement...
    </Button>
  ),
};

export const Disabled: Story = {
  args: { disabled: true, children: 'Désactivé' },
};

export const AllVariants: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      <Button>Default</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="destructive">Destructive</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="link">Link</Button>
    </div>
  ),
};
