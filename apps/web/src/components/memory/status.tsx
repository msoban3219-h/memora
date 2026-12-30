import { AlertCircle, Loader2 } from 'lucide-react';
import type { MemoryStatus } from '@memora/shared';
import { cn } from '@/lib/utils';

const LABELS: Record<MemoryStatus, string> = {
  uploaded: 'Waiting to start',
  processing: 'Processing',
  extracting_text: 'Extracting text',
  generating_embeddings: 'Preparing AI search',
  completed: 'Ready',
  failed: 'Needs attention',
};
const ORDER: MemoryStatus[] = ['uploaded', 'processing', 'extracting_text', 'generating_embeddings'];

export function StatusBadge({ status, className }: { status: MemoryStatus; className?: string }) {
  if (status === 'completed') return null;
  const failed = status === 'failed';
  const Icon = failed ? AlertCircle : Loader2;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        failed ? 'text-danger' : 'text-primary',
        className,
      )}
    >
      <Icon className={cn('size-3.5', !failed && 'animate-spin')} aria-hidden />
      {LABELS[status]}
    </span>
  );
}
export function StatusProgress({ status }: { status: MemoryStatus }) {
  const step = ORDER.indexOf(status);
  if (step === -1) return null;
  return (
    <div role="status" className="rounded-xl border bg-surface p-4">
      <StatusBadge status={status} className="text-sm" />
      <div className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden>
        {ORDER.map((item, index) => (
          <span key={item} className={cn('h-1 rounded-full', index <= step ? 'bg-primary' : 'bg-muted')} />
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        You can leave this page. It carries on in the background.
      </p>
    </div>
  );
}
