/**
 * Configuration Stryker (mutation testing) — web-front, COUCHE LOGIQUE.
 *
 * Le runner vitest réutilise `vitest.config.ts` (autonome : jsdom, alias, setup).
 * On NE mute QUE la logique « back-like » :
 *   - infrastructure/api (intercepteur axios, queryClient, clients)
 *   - presentation/hooks, providers (hors câblage), guard
 *   - lib
 *
 * On exclut la présentation (components/ui, layout, forms, pages) : y muter du
 * JSX/markup produit des survivants équivalents — couverte par les tests
 * d'interaction + Storybook + E2E, pas par mutation.
 */
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  testRunner: 'vitest',
  // Déclaration explicite : l'auto-découverte par glob échoue avec le
  // node_modules isolé de pnpm (paquets symlinkés).
  plugins: ['@stryker-mutator/vitest-runner'],
  coverageAnalysis: 'perTest',

  mutate: [
    'src/infrastructure/api/**/*.ts',
    'src/presentation/hooks/**/*.{ts,tsx}',
    'src/presentation/providers/**/*.tsx',
    'src/presentation/guard/**/*.tsx',
    'src/lib/**/*.ts',
    // Exclusions
    '!src/**/*.test.{ts,tsx}',
    '!src/**/*.stories.{ts,tsx}',
    // Câblage de composition (pas de domaine d'entrée)
    '!src/presentation/providers/AppProviders.tsx',
    '!src/presentation/providers/QueryProvider.tsx',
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

export default config;
