import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Home } from './Home';

const meta: Meta<typeof Home> = {
  title: 'Pages/Home',
  component: Home,
  tags: ['autodocs'],
};
export default meta;

type Story = StoryObj<typeof Home>;

export const Default: Story = {};
