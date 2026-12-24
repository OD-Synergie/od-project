import type { StorybookConfig } from '@storybook/nextjs-vite';

/**
 * Storybook du front Next.js — builder Vite via le framework `@storybook/nextjs-vite`.
 */
const config: StorybookConfig = {
  stories: ['../src/**/*.mdx', '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: [
    'storybook/viewport',
    '@chromatic-com/storybook',
    '@storybook/addon-a11y',
    '@storybook/addon-docs',
    '@storybook/addon-onboarding',
  ],
  framework: '@storybook/nextjs-vite',
};

export default config;
