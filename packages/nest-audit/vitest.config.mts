import { defineConfig } from 'vitest/config';

// Les mails affichent l'heure de Paris quel que soit le fuseau du serveur : les
// tests tournent en UTC (fuseau du serveur de production) pour qu'un oubli de
// `timeZone: 'Europe/Paris'` se voie aussi sur une machine réglée sur Paris.
// Posé ici, avant le démarrage des workers, il vaut pour vitest comme pour
// Stryker (un changement de TZ en cours de test n'atteint pas les threads).
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
