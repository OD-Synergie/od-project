import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LandingPage } from './LandingPage';

/** Zone CSP statique ('unsafe-inline') pour le SEO — cf. middleware.ts. Pas d'auth ni d'API. */
const meta: Meta<typeof LandingPage> = {
  title: 'Pages/LandingPage',
  component: LandingPage,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
};
export default meta;

type Story = StoryObj<typeof LandingPage>;

export const Default: Story = {};
