import { Archive, ArchiveRestore, MoreHorizontal, RotateCcw, Star, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import type { MemoryListItemDto } from '@memora/shared';
import { Badge, Button, Card, Menu, MenuContent, MenuItem, MenuTrigger, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useMemoryAction, useToggleFavorite } from '@/lib/queries';
import { cn, timeAgo } from '@/lib/utils';
import { StatusBadge } from './status';
import { TypeIcon } from './type-icon';

/** Moves to the trash with an undo button, instead of asking for confirmation every time. */
export function useTrashMemory(onDone?: () => void) {
  const restore = useMemoryAction((id: string) => api.post(`/memories/${id}/restore`), 'Restored');
  return useMemoryAction(async (memory: { id: string; title: string }) => {
    await api.delete(`/memories/${memory.id}`);
    toast('Moved to trash', {
      description: memory.title,
      action: { label: 'Undo', onClick: () => restore.mutate(memory.id) },
    });
    onDone?.();
  });
}

export function MemoryCard({ memory, extra }: { memory: MemoryListItemDto; extra?: React.ReactNode }) {
  const favorite = useToggleFavorite();
  const trash = useTrashMemory();
  const archive = useMemoryAction(
    () => api.put(`/memories/${memory.id}/archive`, { value: !memory.isArchived }),
    memory.isArchived ? 'Moved out of the archive' : 'Archived',
  );
  const retry = useMemoryAction(() => api.post(`/memories/${memory.id}/retry`), 'Trying again');
  return (
    <Card className="group relative flex min-h-44 flex-col p-4 transition-colors focus-within:border-ring hover:border-muted-foreground/40">
      <div className="flex items-start gap-3">
        <TypeIcon type={memory.type} />
        <h3 className="min-w-0 flex-1 pt-1 leading-snug font-medium">
          <Link
            to={`/app/memories/${memory.id}`}
            className="line-clamp-2 break-words outline-none after:absolute after:inset-0 after:rounded-xl"
          >
            {memory.title}
          </Link>
        </h3>
        <div className="relative z-10 -mt-1 -mr-2 flex">
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label={memory.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={memory.isFavorite}
            onClick={() => favorite.mutate({ id: memory.id, value: !memory.isFavorite })}
          >
            <Star
              className={cn(memory.isFavorite ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground')}
            />
          </Button>
          <Menu>
            <MenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground"
                aria-label={`Actions for ${memory.title}`}
              >
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent>
              {memory.status === 'failed' && (
                <MenuItem onSelect={() => retry.mutate()}>
                  <RotateCcw />
                  Try again
                </MenuItem>
              )}
              <MenuItem onSelect={() => archive.mutate()}>
                {memory.isArchived ? <ArchiveRestore /> : <Archive />}
                {memory.isArchived ? 'Unarchive' : 'Archive'}
              </MenuItem>
              <MenuItem danger onSelect={() => trash.mutate(memory)}>
                <Trash2 />
                Move to trash
              </MenuItem>
              {extra}
            </MenuContent>
          </Menu>
        </div>
      </div>
      <p className="mt-2.5 line-clamp-3 text-sm break-words text-muted-foreground">
        {memory.description || memory.excerpt || (memory.status === 'failed' ? memory.processingError : '')}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-3 text-xs text-muted-foreground">
        <StatusBadge status={memory.status} />
        <time dateTime={memory.createdAt} title={new Date(memory.createdAt).toLocaleString()}>
          {timeAgo(memory.createdAt)}
        </time>
        {memory.siteName && <span className="truncate">{memory.siteName}</span>}
        {memory.tags.slice(0, 2).map((tag) => (
          <Badge key={tag} className="max-w-32">
            <span className="truncate">{tag}</span>
          </Badge>
        ))}
        {memory.tags.length > 2 && <span>+{memory.tags.length - 2}</span>}
      </div>
    </Card>
  );
}
export const MemoryGrid = ({ children }: { children: React.ReactNode }) => (
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
);
export const MemoryGridSkeleton = () => (
  <MemoryGrid>
    {Array.from({ length: 6 }, (_, index) => (
      <Skeleton key={index} className="h-44 rounded-xl" />
    ))}
  </MemoryGrid>
);

export function MemoryRow({
  memory,
  detail,
}: {
  memory: Pick<MemoryListItemDto, 'id' | 'title' | 'type'> & Partial<MemoryListItemDto>;
  detail?: string;
}) {
  return (
    <Link
      to={`/app/memories/${memory.id}`}
      className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted"
    >
      <TypeIcon type={memory.type} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{memory.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {memory.status && memory.status !== 'completed' ? (
            <StatusBadge status={memory.status} />
          ) : (
            (detail ?? (memory.createdAt && timeAgo(memory.createdAt)))
          )}
        </span>
      </span>
    </Link>
  );
}
