import { APP_NAME } from '@memora/shared';
import { cn } from '@/lib/utils';

export const Logo = ({ className }: { className?: string }) => (
  <span className={cn('inline-flex items-center gap-2 text-[17px] font-semibold tracking-tight', className)}>
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path
        d="M8.5 23V9.5L16 18l7.5-8.5V23"
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    {APP_NAME}
  </span>
);
