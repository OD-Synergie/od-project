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
      'test/**',
      'coverage/**',
      'eslint.config.js',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },
    rules: {
      '@typescript-eslint/interface-name-prefix': 'off',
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
      // Complexité cyclomatique / imbrication : mêmes seuils qu'un projet
      // NestJS identité/auth de référence (FranceConnect/eIDAS, DINUM).
      complexity: ['error', { max: 4 }],
      'max-depth': ['error', { max: 2 }],
      'max-nested-callbacks': ['error', { max: 1 }],
      'max-statements-per-line': ['error', { max: 1 }],
    },
  },
  {
    // Specs : `describe`/`it` imbriqués, et décompositions qui énumèrent des cas.
    files: ['**/*.spec.ts'],
    rules: {
      complexity: 'off',
      'max-nested-callbacks': 'off',
    },
  },
);
