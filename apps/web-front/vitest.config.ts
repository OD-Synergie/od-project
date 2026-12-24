import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

/**
 * Config Vitest AUTONOME du front Next.
 *
 * Contrairement à web-front (où Vitest dérivait de `vite.config.ts`), Next n'a pas
 * de config Vite applicative. On redéclare donc ici, une fois, ce dont les tests
 * ont besoin : le plugin React (JSX/TSX), l'environnement jsdom, les alias de
 * chemins (miroir de tsconfig.json), le setup et les exclusions de coverage.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@app': fileURLToPath(new URL('./src/presentation/app', import.meta.url)),
      '@pages': fileURLToPath(
        new URL('./src/presentation/pages', import.meta.url),
      ),
      '@providers': fileURLToPath(
        new URL('./src/presentation/providers', import.meta.url),
      ),
      '@contexts': fileURLToPath(
        new URL('./src/presentation/contexts', import.meta.url),
      ),
      '@api': fileURLToPath(
        new URL('./src/infrastructure/api', import.meta.url),
      ),
      '@components': fileURLToPath(
        new URL('./src/components', import.meta.url),
      ),
      '@forms': fileURLToPath(
        new URL('./src/components/forms', import.meta.url),
      ),
      '@hooks': fileURLToPath(
        new URL('./src/presentation/hooks', import.meta.url),
      ),
      '@schemas': fileURLToPath(new URL('./src/schemas', import.meta.url)),
      '@layout': fileURLToPath(
        new URL('./src/components/layout', import.meta.url),
      ),
      '@typings': fileURLToPath(new URL('./src/types', import.meta.url)),
      '@guard': fileURLToPath(
        new URL('./src/presentation/guard', import.meta.url),
      ),
      '@enums': fileURLToPath(new URL('./src/enums', import.meta.url)),
      '@domain': fileURLToPath(new URL('./src/domain', import.meta.url)),
      '@infrastructure': fileURLToPath(
        new URL('./src/infrastructure', import.meta.url),
      ),
      '@presentation': fileURLToPath(
        new URL('./src/presentation', import.meta.url),
      ),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        '.next/',
        '**/*.test.{ts,tsx}',
        '**/*.spec.{ts,tsx}',
        '**/*.stories.{ts,tsx}',
        // Configs et déclarations (pas de logique exécutée)
        '**/*.config.{js,mjs,mts,cjs,ts}',
        '**/*.d.ts',
        // Storybook
        '**/.storybook/**',
        // Bootstrap App Router (layout/page/route/sitemap/robots) — couvert par les E2E
        'app/**',
        '**/src/presentation/app/**',
        // Setup de tests
        '**/src/test/**',
        // Types / interfaces / enums (pas de runtime à mesurer)
        '**/src/types/**',
        '**/src/enums/**',
        '**/domain/ports/**',
        // Primitives design-system shadcn (vérifiées par Storybook + consommateurs)
        '**/components/ui/**',
        // Câblage de composition (imbrication de providers) — vérifié par les E2E
        '**/providers/AppProviders.tsx',
        '**/providers/QueryProvider.tsx',
      ],
    },
  },
});
