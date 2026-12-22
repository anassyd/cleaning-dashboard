// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*'],
  },
  {
    // rules/logging.md: no console in committed code, except through src/lib/logger.ts.
    rules: { 'no-console': 'error' },
  },
]);
