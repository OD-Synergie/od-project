/**
 * Configuration Stryker (mutation testing) — package nest-email-verification.
 *
 * Le runner vitest réutilise `vitest.config.mts`. On mute les services, le
 * handler et les exceptions ; on exclut le câblage DI (`*.module.ts`), les
 * types (`email-verification.types.ts` — interfaces/tokens/const catalogue) et
 * le barrel.
 */
export default {
  testRunner: 'vitest',
  // Déclaration explicite : l'auto-découverte par glob `@stryker-mutator/*`
  // échoue avec le node_modules isolé de pnpm (paquets symlinkés).
  plugins: ['@stryker-mutator/vitest-runner'],
  coverageAnalysis: 'perTest',

  mutate: [
    'src/**/*.ts',
    '!src/**/*.spec.ts',
    '!src/index.ts',
    '!src/email-verification.module.ts',
    '!src/email-verification.types.ts',
  ],

  reporters: ['html', 'clear-text', 'progress'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  // break : cliquet anti-régression, posé juste sous le score atteint (le run
  // échoue en dessous). Un mutant équivalent se signale dans le code, sur sa
  // ligne (`// Stryker disable next-line <Mutateur>: raison`), jamais en baissant
  // ce seuil. high/low : couleurs du rapport HTML seulement, `low` aligné sur
  // `break`. Mode incrémental : après l'ajout de tests sur du code exécuté au
  // chargement d'un fichier (schéma, constante, exception construite hors d'un
  // test), relancer avec `--force`, sinon d'anciens « survivants » sont recopiés.
  thresholds: { high: 100, low: 98, break: 98 },
  incremental: true,
};
