// Unit and component tests (jest-expo). Runs without a device, a network or the backend.
/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/src/**/*.test.tsx'],
  setupFiles: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@cpm/shared$': '<rootDir>/../shared/src/index.ts',
    // shared/ uses ESM-style ".js" imports in TypeScript source.
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};
