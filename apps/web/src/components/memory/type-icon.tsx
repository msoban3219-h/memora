import { File, FileText, Image, Link2, NotebookPen, ScrollText, type LucideIcon } from 'lucide-react';
import type { MemoryType } from '@memora/shared';
import { cn } from '@/lib/utils';

export const TYPE_META: Record<MemoryType, { label: string; icon: LucideIcon }> = {
  note: { label: 'Note', icon: NotebookPen },
  text: { label: 'Text file', icon: ScrollText },
  pdf: { label: 'PDF', icon: FileText },
  docx: { label: 'Word document', icon: File },
  image: { label: 'Image', icon: Image },
  url: { label: 'Web page', icon: Link2 },
};
export function TypeIcon({ type, className }: { type: MemoryType; className?: string }) {
  const { icon: Icon, label } = TYPE_META[type];
  const color = `var(--type-${type})`;
  return (
    <span
      title={label}
      className={cn('grid size-8 shrink-0 place-items-center rounded-lg', className)}
      style={{ color, backgroundColor: `color-mix(in oklab, ${color} 13%, transparent)` }}
    >
      <Icon className="size-4" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}
