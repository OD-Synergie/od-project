module.exports = function (api) {
    // Detox tests tournent via babel-jest côté Node. babel-preset-expo y injecte
    // `import { env } from 'expo/virtual/env'` (ESM) que Jest ne sait pas parser.
    // On bascule sur un preset minimal (TypeScript uniquement) quand c'est jest.
    //
    // Exception : les tests unitaires RNTL (`pnpm test:rntl`, EXPO_JEST=1) passent
    // AUSSI par babel-jest mais ont besoin de babel-preset-expo (transfo du source
    // React Native / Flow). jest-expo mappe `expo/virtual/env`, donc le problème
    // ci-dessus ne se pose pas dans ce contexte → on garde le preset Expo complet.
    const isJest = api.caller(
        (caller) => caller && caller.name === 'babel-jest',
    );
    const isExpoJest = process.env.EXPO_JEST === '1';

    if (isJest && !isExpoJest) {
        return {
            presets: ['@babel/preset-typescript'],
            plugins: ['@babel/plugin-transform-modules-commonjs'],
        };
    }

    return {
        presets: ['babel-preset-expo'],
        plugins: [
            '@babel/plugin-transform-export-namespace-from',
            [
                'module-resolver',
                {
                    root: ['./src'],
                    alias: {
                        '@mobile': './src',
                    },
                },
            ],
        ],
    };
};
