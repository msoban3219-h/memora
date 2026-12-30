'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { refreshSession } from '@/lib/api';
import { createQueryClient } from '@/lib/queries';
import { useAuth } from '@/stores/auth';
import { watchSystemTheme } from '@/stores/ui';
import { Toasts } from './toasts';

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  useEffect(() => {
    // The next person on this device must never see cached data from the previous one.
    const stopAuth = useAuth.subscribe((state, previous) => {
      if (previous.user && state.user?.id !== previous.user.id) client.clear();
    });
    const stopTheme = watchSystemTheme();
    void refreshSession();
    return () => {
      stopAuth();
      stopTheme();
    };
  }, [client]);
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toasts />
    </QueryClientProvider>
  );
}
