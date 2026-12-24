/**
 * Configuration Stryker (mutation testing) — web-back uniquement.
 *
 * Le runner vitest réutilise `vitest.config.mts` (alias @features/@shared/...,
 * .env.test, setup) — aucune duplication de config nécessaire.
 *
 * Le périmètre `mutate` reflète EXACTEMENT les exclusions de couverture
 * (cf. vitest.config.mts) : on ne mute pas le câblage DI, les types, les DTOs
 * ni le plumbing couvert par les E2E. Mutation testing = mesurer la qualité
 * des assertions sur la logique métier, pas le bruit.
 */
export default {
  testRunner: 'vitest',
  // Déclaration explicite : l'auto-découverte par glob `@stryker-mutator/*`
  // échoue avec le node_modules isolé de pnpm (paquets symlinkés).
  plugins: ['@stryker-mutator/vitest-runner'],
  // perTest : Stryker ne rejoue que les tests qui couvrent chaque mutant.
  // Indispensable pour des temps de run raisonnables.
  coverageAnalysis: 'perTest',

  mutate: [
    'src/**/*.ts',
    // Specs
    '!src/**/*.spec.ts',
    // Bootstrap (couvert par les E2E)
    '!src/main.ts',
    // Point d'entrée du mode commande (contexte Nest sans HTTP) : la logique
    // est dans features/admin/admin.cli.ts, testée
    '!src/cli.ts',
    // Wiring DI (vérifié au boot e2e)
    '!src/**/*.module.ts',
    // Câblage Prisma (adapter + lifecycle, couvert par les E2E)
    '!src/prisma/prisma.service.ts',
    // DTOs générés par createZodDto
    '!src/**/*.dto.ts',
    // Configs
    '!src/**/*.config.*',
    // Schéma de validation d'env (Zod déclaratif : regex/défauts/messages).
    // La logique de validateEnv reste couverte en TU (pass/fail + bornes) ;
    // muter le schéma déclaratif = bruit sans valeur comportementale.
    '!src/lib/env.ts',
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

  // Run incrémental : seuls les fichiers changés sont re-mutés ensuite.
  incremental: true,
};
