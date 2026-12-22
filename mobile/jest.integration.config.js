// Integration tests: the app's own API client, session manager and sync engine against the REAL
// backend and the local Supabase stack (no mocks of the API). Node environment, no React Native.
/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/integration/**/*.test.ts'],
  transform: { '^.+\\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@cpm/shared$': '<rootDir>/../shared/src/index.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  globalSetup: '<rootDir>/integration/global-setup.js',
  globalTeardown: '<rootDir>/integration/global-teardown.js',
  testTimeout: 60000,
  maxWorkers: 1,
};
