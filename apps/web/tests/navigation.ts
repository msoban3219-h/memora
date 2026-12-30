import { useMemo, useSyncExternalStore } from 'react';

// Stands in for the Next.js router, which only exists inside a running app.
let address = new URL('http://localhost/');
let pattern = '/';
const listeners = new Set<() => void>();
const go = (to: string) => {
  address = new URL(to, address);
  listeners.forEach((notify) => notify());
};
const router = {
  push: go,
  replace: go,
  prefetch: () => undefined,
  back: () => undefined,
  refresh: () => undefined,
};

export function openAt(at: string, path: string): void {
  pattern = path;
  address = new URL(at, 'http://localhost/');
}
const useAddress = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => address.href,
  );
export const useRouter = () => router;
export const usePathname = () => new URL(useAddress()).pathname;
export function useSearchParams() {
  const href = useAddress();
  return useMemo(() => new URL(href).searchParams, [href]);
}
export function useParams() {
  const parts = usePathname().split('/');
  return Object.fromEntries(
    pattern
      .split('/')
      .flatMap((name, i) => (name.startsWith(':') && parts[i] ? [[name.slice(1), parts[i]]] : [])),
  );
}
