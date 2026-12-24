import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import storybook from 'eslint-plugin-storybook';

/**
 * Config ESLint (flat) du front Next.js. `eslint-config-next` v16 expose
 * directement des configs flat (plus besoin de FlatCompat / @eslint/eslintrc).
 */
const config = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  ...storybook.configs['flat/recommended'],
  {
    rules: {
      // App 100 % francophone : les apostrophes dans le texte JSX (l'utilisateur,
      // Êtes-vous sûr…) sont partout. La règle de Next est désactivée.
      'react/no-unescaped-entities': 'off',
      // `storybook/viewport` est un addon *core* (sous-chemin du package `storybook`,
      // pas un package npm séparé) : la règle no-uninstalled-addons vérifie la
      // présence d'une clé de dépendance du même nom, qui n'existe jamais pour un
      // sous-chemin. `ignore` est l'échappatoire prévue (leur liste blanche interne
      // ne contient que `storybook/test`).
      'storybook/no-uninstalled-addons': [
        'error',
        { ignore: ['storybook/viewport'] },
      ],
      // Au-delà de 4 paramètres, passer un objet plutôt qu'empiler des
      // arguments positionnels. Constructeurs exemptés, comme dans tout le dépôt —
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
    ignores: ['.next/**', 'next-env.d.ts', 'storybook-static/**'],
  },
];

export default config;
