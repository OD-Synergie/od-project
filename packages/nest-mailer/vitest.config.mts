import { defineConfig } from 'vitest/config';

// Tests en UTC (fuseau du serveur de production) : un oubli de
// `timeZone: 'Europe/Paris'` dans `formatMailDate` se voit aussi sur une
// machine réglée sur Paris. Posé ici, avant le démarrage des workers.
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
