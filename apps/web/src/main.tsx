import '@fontsource-variable/geist';
import './index.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { Toasts } from './components/toasts';
import { refreshSession } from './lib/api';
import { createQueryClient } from './lib/queries';
import { router } from './router';
import { useAuth } from './stores/auth';
import { watchSystemTheme } from './stores/ui';

const queryClient = createQueryClient();
// The next person on this device must never see cached data from the previous one.
useAuth.subscribe((state, previous) => {
  if (previous.user && state.user?.id !== previous.user.id) queryClient.clear();
});
watchSystemTheme();
void refreshSession();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toasts />
    </QueryClientProvider>
  </StrictMode>,
);
