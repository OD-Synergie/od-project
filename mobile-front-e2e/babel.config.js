// Tests Detox tournent côté Node via babel-jest. Preset minimal TypeScript +
// plugin ESM → CJS (Jest ne sait pas parser ESM nativement).
module.exports = {
    presets: ['@babel/preset-typescript'],
    plugins: ['@babel/plugin-transform-modules-commonjs'],
};
