import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@memora/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    globalSetup: './tests/global-setup.ts',
    include: ['tests/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 60_000,
    // Each file uses its own database, so files can run at the same time.
    maxWorkers: 4,
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://set-by-global-setup',
      JWT_SECRET: 'test-only-jwt-secret-0123456789abcdef',
      FILE_URL_SECRET: 'test-only-file-secret-0123456789abcdef',
      ENCRYPTION_KEY: 'test-only-encryption-key-0123456789abcdef',
      WEB_URL: 'http://localhost:5173',
      API_URL: 'http://localhost:4000',
      LOCAL_STORAGE_DIR: '../../.data/test-files',
      RAG_MIN_SIMILARITY: '0.2',
      REDIS_URL: '',
      GEMINI_API_KEY: '',
      SEARCH_DRIVER: 'local',
      STORAGE_DRIVER: 'local',
    },
  },
});
