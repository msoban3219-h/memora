import path from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

const root = path.resolve(import.meta.dirname, '../..');

export default function config(phase: string): NextConfig {
  const dev = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    poweredByHeader: false,
    // The Docker image needs a folder that runs by itself. Vercel makes its own.
    output: process.env.BUILD_STANDALONE ? 'standalone' : undefined,
    outputFileTracingRoot: root,
    turbopack: { root },
    // These are read from disk while running, which the build cannot see.
    outputFileTracingIncludes: {
      '/api/[...path]': ['../../node_modules/swagger-ui-dist/*.{js,css,png,html}'],
    },
    // Secrets and local data must never become part of a deployment.
    outputFileTracingExcludes: { '/*': ['../../.env*', '../../.data/**', '../../apps/*/tests/**', '.env*'] },
    // The API documentation page works with a slash at the end.
    skipTrailingSlashRedirect: true,
    headers: () =>
      Promise.resolve([
        {
          source: '/((?!api/).*)',
          headers: [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          ],
        },
      ]),
    // In development the API runs beside Next.js, so that it restarts by itself after a change.
    ...(dev
      ? {
          experimental: { proxyTimeout: 180_000 },
          rewrites: () =>
            Promise.resolve({
              beforeFiles: [
                // The general rule drops the slash at the end, and this page redirects to add it again.
                {
                  source: '/api/docs/',
                  destination: `${process.env.API_PROXY ?? 'http://localhost:4000'}/api/docs/`,
                },
                {
                  source: '/api/:path*',
                  destination: `${process.env.API_PROXY ?? 'http://localhost:4000'}/api/:path*`,
                },
              ],
              afterFiles: [],
              fallback: [],
            }),
        }
      : {}),
  };
}
