/**
 * Configuration Stryker (mutation testing) — mobile-front, COUCHE LOGIQUE.
 *
 * Le runner jest réutilise `jest.config.js` (preset jest-expo, RNTL, env
 * EXPO_PUBLIC_API_URL via jest.setup.ts). Le script `test:mutation` pose
 * `EXPO_JEST=1` (hérité par le jest enfant) pour que babel utilise
 * babel-preset-expo (cf. babel.config.js). On NE mute QUE la logique
 * « testable unitairement » :
 *   - application/usecases (login, signup, logout, load-profile)
 *   - infrastructure/api (axios + intercepteurs, clients) + storage (keychain)
 *   - presentation/hooks + providers (state/effets, hors JSX de présentation)
 *   - schemas (Zod)
 *
 * On exclut les screens (JSX/markup), la navigation et App : muter du rendu
 * produit des survivants équivalents ou des assertions DOM fragiles — c'est
 * couvert par les E2E Detox, pas par la mutation. Même stratégie que web-front
 * (présentation hors périmètre).
 */
export default {
    testRunner: 'jest',
    // Déclaration explicite : l'auto-découverte par glob échoue avec le
    // node_modules isolé de pnpm (paquets symlinkés).
    plugins: ['@stryker-mutator/jest-runner'],
    jest: { projectType: 'custom', configFile: 'jest.config.js' },
    coverageAnalysis: 'perTest',

    // Ne pas copier les dossiers natifs (gitignorés, régénérés par expo prebuild)
    // dans le sandbox : les TU mockent react-native, et les symlinks de
    // `ios/Pods` font planter la copie. android/ idem.
    ignorePatterns: ['ios', 'android', '.expo', 'reports', 'coverage', 'dist'],

    mutate: [
        'src/application/**/*.ts',
        'src/infrastructure/api/**/*.ts',
        'src/infrastructure/storage/**/*.ts',
        'src/presentation/hooks/**/*.{ts,tsx}',
        'src/presentation/providers/**/*.tsx',
        'src/schemas/**/*.ts',
        // Exclusions
        '!src/**/*.{test,spec}.{ts,tsx}',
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
