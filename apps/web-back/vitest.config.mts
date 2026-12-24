import { defineConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { config } from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Charger les variables d'environnement depuis .env.test
config({ path: resolve(__dirname, '.env.test') });

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'dist/',
        'test/',
        '**/*.spec.ts',
        '**/*.e2e-spec.ts',
        // Configs et déclarations (pas de logique exécutée)
        '**/*.config.{js,mjs,mts,cjs,ts}',
        '**/eslint.config.*',
        '**/vitest.config.*',
        '**/prisma.config.*',
        '**/*.d.ts',
        // Bootstrap (couvert par les E2E)
        '**/main.ts',
        // Wiring DI (cohérence vérifiée par les E2E au boot de l'app)
        '**/*.module.ts',
        // Câblage Prisma sans logique métier (adapter pg + lifecycle
        // connect/disconnect) — la vraie connexion DB est vérifiée par les E2E
        // (boot + /health/ready), non mockable utilement en TU.
        '**/prisma/prisma.service.ts',
        // DTOs : classes générées par `createZodDto`, validation testée
        // indirectement via les controllers / E2E
        '**/*.dto.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@features': resolve(__dirname, './src/features'),
      '@shared': resolve(__dirname, './src/shared'),
      '@db-prisma': resolve(__dirname, './src/prisma'),
      '@lib': resolve(__dirname, './src/lib'),
      '@app': resolve(__dirname, './src'),
    },
  },
});
