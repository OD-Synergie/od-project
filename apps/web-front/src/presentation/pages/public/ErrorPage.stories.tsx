import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { setFlashError } from '@/lib/flashError';
import { ErrorPage } from './ErrorPage';

const meta: Meta<typeof ErrorPage> = {
  title: 'Pages/ErrorPage',
  component: ErrorPage,
  tags: ['autodocs'],
  parameters: { nextjs: { appDirectory: true } },
};
export default meta;

type Story = StoryObj<typeof ErrorPage>;

/** Sans message stocké, le composant retombe sur son texte générique. */
export const Default: Story = {};

/** Le message est posé dans sessionStorage par `ErrorProvider.handleError`. */
export const WithMessage: Story = {
  render: () => {
    setFlashError('Votre session a expiré, veuillez vous reconnecter.');
    return <ErrorPage />;
  },
};
