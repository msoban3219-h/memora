import { Toaster } from 'sonner';
import { useUi } from '@/stores/ui';

export function Toasts() {
  const theme = useUi((state) => state.theme);
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      toastOptions={{
        style: { background: 'var(--raised)', color: 'var(--foreground)', borderColor: 'var(--border)' },
      }}
    />
  );
}
