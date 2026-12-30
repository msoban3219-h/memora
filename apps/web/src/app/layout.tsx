import '@fontsource-variable/geist';
import '../app.css';
import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: { default: 'Memora', template: '%s · Memora' },
  description: 'Save notes, files and links in one place, then find them by asking.',
  icons: { icon: { url: '/favicon.svg', type: 'image/svg+xml' } },
};
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f8f8' },
    { media: '(prefers-color-scheme: dark)', color: '#131516' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every visit needs its own nonce for the Content-Security-Policy, so pages are not prerendered.
  await connection();
  return (
    // theme.js adds the "dark" class before React starts.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script src="/theme.js" />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
