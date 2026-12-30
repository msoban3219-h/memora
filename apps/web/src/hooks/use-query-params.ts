import { usePathname, useRouter, useSearchParams } from '@/lib/navigation';

/** Filters live in the address, so they survive a reload and can be shared. */
export function useQueryParams() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const change = (changes: Record<string, string | null>, { replace = false } = {}) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const address = next.size ? `${pathname}?${next.toString()}` : pathname;
    if (replace) router.replace(address, { scroll: false });
    else router.push(address, { scroll: false });
  };
  return [params, change] as const;
}
