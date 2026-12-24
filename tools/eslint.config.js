// @ts-check
import eslint from '@eslint/js';
import prettier from 'eslint-plugin-prettier/recommended';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const tooManyParams =
  'Plus de 4 paramètres : passer un objet plutôt que des arguments positionnels.';

export default tseslint.config(
  {
    ignores: ['node_modules/**', '**/*.spec.ts', 'eslint.config.js'],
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
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Mêmes seuils que les packages du dépôt.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'FunctionExpression[params.length>4]',
          message: tooManyParams,
        },
        {
          selector: 'FunctionDeclaration[params.length>4]',
          message: tooManyParams,
        },
        {
          selector: 'ArrowFunctionExpression[params.length>4]',
          message: tooManyParams,
        },
      ],
      complexity: ['error', { max: 4 }],
      'max-depth': ['error', { max: 2 }],
      'max-nested-callbacks': ['error', { max: 1 }],
      'max-statements-per-line': ['error', { max: 1 }],
    },
  },
);
