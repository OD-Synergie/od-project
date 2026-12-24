// Config Jest (jest-expo) — runner unique de mobile-front.
// À lancer via `pnpm test` (qui pose EXPO_JEST=1 pour activer babel-preset-expo,
// cf. babel.config.js).
module.exports = {
    preset: 'jest-expo',
    testMatch: ['**/*.{test,spec}.{ts,tsx}'],
    setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
};
