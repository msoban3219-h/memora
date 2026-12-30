import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const proxy = { '/api': { target: process.env.API_PROXY ?? 'http://localhost:4000' } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@/': `${local('./src')}/`, '@memora/shared': local('../../packages/shared/src/index.ts') },
  },
  server: {
    port: 5173,
    strictPort: true,
    // The browser sees one origin, so the session cookie works the same way as in production.
    proxy,
  },
  // The same policy as docker/nginx.conf.template, so "npm run preview" shows what production allows.
  preview: {
    port: 5173,
    proxy,
    headers: {
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.tsx', 'tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 15_000,
  },
});
