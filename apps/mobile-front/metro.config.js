const { getDefaultConfig } = require('expo/metro-config');
const { mergeConfig } = require('@react-native/metro-config');
const path = require('path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const defaultConfig = getDefaultConfig(projectRoot);

const config = {
    watchFolders: [
        // Permet de résoudre les node_modules à la racine du monorepo
        monorepoRoot,
    ],
    resolver: {
        // Chercher les node_modules dans mobile/ puis à la racine
        nodeModulesPaths: [
            path.resolve(projectRoot, 'node_modules'),
            path.resolve(monorepoRoot, 'node_modules'),
        ],
        // Forcer la résolution de react-native depuis mobile/
        extraNodeModules: {
            'react-native': path.resolve(
                projectRoot,
                'node_modules',
                'react-native',
            ),
        },
        // Priorite CJS pour eviter le `export * as` de Zod 4 ESM incompatible Metro
        resolverMainFields: ['react-native', 'main'],
    },
    transformer: {
        getTransformOptions: async () => ({
            transform: {
                experimentalImportSupport: false,
                inlineRequires: true,
            },
        }),
    },
};

module.exports = mergeConfig(defaultConfig, config);
