import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

const { INTEGRATION_REDIS_URL, INTEGRATION_MONGODB_URI } = process.env;
if (!INTEGRATION_REDIS_URL || !INTEGRATION_MONGODB_URI) {
  throw new Error('Set INTEGRATION_REDIS_URL and INTEGRATION_MONGODB_URI to disposable servers');
}
const config = mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 120_000,
      hookTimeout: 180_000,
      env: { REDIS_URL: INTEGRATION_REDIS_URL, MONGODB_URI: INTEGRATION_MONGODB_URI, SEARCH_DRIVER: 'atlas' },
    },
  }),
);
config.test!.globalSetup = [];
config.test!.include = ['tests/integration/**/*.test.ts'];
export default config;
