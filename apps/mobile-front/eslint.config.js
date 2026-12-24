// @ts-check
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const prettier = require('eslint-plugin-prettier/recommended');
const globals = require('globals');

module.exports = tseslint.config(
    {
        ignores: [
            'dist/**',
            'node_modules/**',
            'e2e/**',
            'ios/**',
            'android/**',
            'plugins/**',
            'coverage/**',
            'eslint.config.js',
            'app.config.ts',
            'babel.config.js',
            'metro.config.js',
            '.detoxrc.js',
        ],
    },
    eslint.configs.recommended,
    ...tseslint.configs.recommended,
    prettier,
    {
        languageOptions: {
            globals: {
                ...globals.browser,
                ...globals.node,
                __DEV__: 'readonly',
            },
            parserOptions: {
                projectService: true,
                tsconfigRootDir: __dirname,
            },
        },
        rules: {
            '@typescript-eslint/explicit-function-return-type': 'off',
            '@typescript-eslint/explicit-module-boundary-types': 'off',
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
            ],
            // Au-delà de 4 paramètres, passer un objet plutôt qu'empiler des
            // arguments positionnels. Constructeurs exemptés (injection DI Nest) —
            // @typescript-eslint/max-params n'a pas d'option pour les exclure,
            // d'où ce hand-roll via no-restricted-syntax.
            'no-restricted-syntax': [
                'error',
                {
                    selector:
                        'FunctionExpression[params.length>4]:not(MethodDefinition[kind="constructor"] > FunctionExpression)',
                    message:
                        'Plus de 4 paramètres : passer un objet plutôt que des arguments positionnels.',
                },
                {
                    selector: 'FunctionDeclaration[params.length>4]',
                    message:
                        'Plus de 4 paramètres : passer un objet plutôt que des arguments positionnels.',
                },
                {
                    selector: 'ArrowFunctionExpression[params.length>4]',
                    message:
                        'Plus de 4 paramètres : passer un objet plutôt que des arguments positionnels.',
                },
            ],
        },
    },
    {
        // `jest.mock` est remonté en tête de fichier : ses fabriques ne peuvent
        // charger un module que par `require()`.
        files: ['**/*.test.ts', '**/*.test.tsx', '**/*.spec.ts'],
        rules: { '@typescript-eslint/no-require-imports': 'off' },
    },
);
