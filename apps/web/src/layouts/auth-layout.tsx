import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { Logo } from '@/components/logo';
import { Offline } from '@/components/offline';
import { Spinner } from '@/components/ui';
import { useAuth } from '@/stores/auth';

export function AuthLayout() {
  const status = useAuth((state) => state.status);
  const location = useLocation();
  // Someone who is signed in may still use a reset link from their email.
  if (status === 'loading') return <Spinner />;
  if (status === 'offline') return <Offline />;
  if (status === 'in' && location.pathname !== '/reset-password')
    return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/app'} replace />;
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-10 sm:justify-center">
      <Link to="/" className="mb-8 rounded-lg">
        <Logo />
      </Link>
      <main className="w-full max-w-sm rounded-2xl border bg-surface p-6 shadow-card sm:p-7">
        <Outlet />
      </main>
    </div>
  );
}
