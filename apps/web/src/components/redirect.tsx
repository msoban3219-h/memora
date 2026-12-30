import { useRouter } from '@/lib/navigation';
import { useEffect } from 'react';
import { Spinner } from './ui';

export function Redirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => router.replace(to), [router, to]);
  return <Spinner />;
}
