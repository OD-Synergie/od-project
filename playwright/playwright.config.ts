import { defineConfig } from '@playwright/test';
import * as dotenv from 'dotenv';

// Charger les variables d'environnement depuis .env
dotenv.config();

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,

  // Forcer l'exécution séquentielle pour éviter les conflits de DB
  workers: 1,
  // Désactiver la parallélisation au sein d'un même fichier
  fullyParallel: false,

  expect: {
    timeout: 5_000,
  },

  use: {
    // Front web (Next) sur mondomain.localhost. `E2E_BASE_URL` surcharge pour
    // viser un autre environnement (préprod). En local, les E2E passent par
    // `pnpm test:e2e:web` (build prod du front : déterministe, CSP par zone
    // stricte), qui pose justement cette var.
    baseURL: process.env.E2E_BASE_URL || 'https://mondomain.localhost',
    ignoreHTTPSErrors: true,
    trace: 'on-first-retry',
  },

  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],

  // Fermer proprement la connexion Prisma à la fin des tests
  globalTeardown: './global-teardown.ts',
});
