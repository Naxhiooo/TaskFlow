import type { Config } from 'jest';

// The integration suites: the real API (routes, middlewares, services, repositories) against a PostgreSQL database
// of their own, named in TEST_DATABASE_URL (see src/__integration__/setup.ts). Without it they are skipped.
const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: 'src',
  testMatch: ['**/__integration__/**/*.test.ts'],
  setupFiles: ['<rootDir>/__integration__/setup.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
};

export default config;
