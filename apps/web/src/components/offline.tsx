import { useEffect, useState } from 'react';
import { refreshSession } from '@/lib/api';
import { Button } from './ui';

export function Offline() {
  const [trying, setTrying] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => void refreshSession(), 5000);
    return () => clearInterval(timer);
  }, []);
  const retry = async () => {
    setTrying(true);
    await refreshSession();
    setTrying(false);
  };
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div role="alert">
        <h1 className="text-xl font-semibold">Memora cannot be reached</h1>
        <p className="mt-2 text-muted-foreground">
          Check your connection. This page tries again every few seconds.
        </p>
        <Button className="mt-6" loading={trying} onClick={() => void retry()}>
          Try now
        </Button>
      </div>
    </main>
  );
}
