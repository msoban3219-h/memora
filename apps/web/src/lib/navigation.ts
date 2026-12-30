import * as next from 'next/navigation';

// Next.js types these as possibly empty, because src/pages exists for the API. In src/app they never are.
export { useRouter } from 'next/navigation';
export const usePathname = () => next.usePathname() ?? '/';
export const useSearchParams = () => next.useSearchParams() ?? new URLSearchParams();
export const useParams = <T extends Record<string, string | undefined>>() =>
  (next.useParams() ?? {}) as Partial<T>;
