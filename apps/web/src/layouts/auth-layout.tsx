'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from '@/lib/navigation';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { Offline } from '@/components/offline';
import { Redirect } from '@/components/redirect';
import { Spinner } from '@/components/ui';
import { useAuth } from '@/stores/auth';

/** Only pages inside the app are allowed, so a crafted link cannot send people to another site. */
const safeNext = (next: string | null) => (next && /^\/app(\/[\w/-]*)?$/.test(next) ? next : '/app');

export function AuthLayout({ children }: { children: ReactNode }) {
  const status = useAuth((state) => state.status);
  const pathname = usePathname();
  const next = useSearchParams().get('next');
  // Someone who is signed in may still use a reset link from their email.
  if (status === 'loading') return <Spinner />;
  if (status === 'offline') return <Offline />;
  if (status === 'in' && pathname !== '/reset-password') return <Redirect to={safeNext(next)} />;
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-10 sm:justify-center">
      <Link href="/" className="mb-8 rounded-lg">
        <Logo />
      </Link>
      <main className="w-full max-w-sm rounded-2xl border bg-surface p-6 shadow-card sm:p-7">{children}</main>
    </div>
  );
}
