'use client';

import { Archive, Library, SearchX, Star, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryParams } from '@/hooks/use-query-params';
import { MEMORY_TYPES, type MemoryListItemDto } from '@memora/shared';
import { MemoryCard, MemoryGrid, MemoryGridSkeleton } from '@/components/memory/memory-card';
import { TYPE_META, TypeIcon } from '@/components/memory/type-icon';
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { useMemories, useMemoryAction, useTrash, type MemoryFilters } from '@/lib/queries';
import { timeAgo } from '@/lib/utils';
import { useUi } from '@/stores/ui';

export const TYPE_OPTIONS = [
  { value: 'all', label: 'All types' },
  ...MEMORY_TYPES.map((type) => ({ value: type, label: TYPE_META[type].label })),
];
export const DATE_OPTIONS = [
  { value: 'any', label: 'Any time' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '365', label: 'Last year' },
];
const SORT_OPTIONS = [
  { value: 'recent', label: 'Recently added' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'title', label: 'A to Z' },
];

/** Start of a day, so that the value (and with it the cache key) stays the same between renders. */
export function daysAgo(days: string | null): string | undefined {
  if (!days || !/^\d{1,4}$/.test(days)) return undefined;
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - Number(days));
  return date.toISOString();
}

/** Loads the next page when the end of the list comes into view. The button also works without scrolling. */
export function LoadMore({
  hasMore,
  loading,
  onLoad,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoad: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const load = useRef(onLoad);
  useEffect(() => {
    load.current = onLoad;
  });
  useEffect(() => {
    if (!ref.current || !hasMore || loading) return;
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && load.current(), {
      rootMargin: '400px',
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [hasMore, loading]);
  return hasMore ? (
    <div ref={ref} className="mt-6 flex justify-center">
      <Button variant="outline" loading={loading} onClick={onLoad}>
        Load more
      </Button>
    </div>
  ) : null;
}

export function MemoryList({
  filters,
  empty,
  extra,
}: {
  filters: MemoryFilters;
  empty: ReactNode;
  extra?: (memory: MemoryListItemDto) => ReactNode;
}) {
  const list = useMemories(filters);
  if (list.isPending) return <MemoryGridSkeleton />;
  if (list.error && !list.data) return <ErrorState error={list.error} retry={() => void list.refetch()} />;
  const items = list.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return <>{empty}</>;
  return (
    <>
      <MemoryGrid>
        {items.map((memory) => (
          <MemoryCard key={memory.id} memory={memory} extra={extra?.(memory)} />
        ))}
      </MemoryGrid>
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onLoad={() => void list.fetchNextPage()}
      />
    </>
  );
}

export function MemoriesPage() {
  const [params, change] = useQueryParams();
  const openAdd = useUi((state) => state.openAdd);
  const set = (key: string, value: string | null) => change({ [key]: value }, { replace: true });
  const type = params.get('type');
  const tag = params.get('tag') ?? undefined;
  const category = params.get('category') ?? undefined;
  const days = params.get('days');
  const sort = params.get('sort') ?? 'recent';
  const filtered = Boolean(type || tag || category || days);
  return (
    <>
      <PageHeader
        title="My memories"
        actions={
          <>
            <Select
              label="Type"
              value={type ?? 'all'}
              options={TYPE_OPTIONS}
              onValueChange={(value) => set('type', value === 'all' ? null : value)}
            />
            <Select
              label="Date"
              value={days ?? 'any'}
              options={DATE_OPTIONS}
              onValueChange={(value) => set('days', value === 'any' ? null : value)}
            />
            <Select
              label="Sort"
              value={sort}
              options={SORT_OPTIONS}
              onValueChange={(value) => set('sort', value === 'recent' ? null : value)}
            />
          </>
        }
      />
      {(tag || category) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {category && <FilterChip label={`Category: ${category}`} onClear={() => set('category', null)} />}
          {tag && <FilterChip label={`Tag: ${tag}`} onClear={() => set('tag', null)} />}
        </div>
      )}
      <MemoryList
        filters={{ type: type ?? undefined, tag, category, from: daysAgo(days), sort }}
        empty={
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="No memories match these filters"
              action={
                <Button
                  variant="outline"
                  onClick={() =>
                    change(
                      { type: null, tag: null, category: null, days: null, sort: null },
                      { replace: true },
                    )
                  }
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Library}
              title="Nothing saved yet"
              action={<Button onClick={() => openAdd()}>Add a memory</Button>}
            >
              Write a note, upload a document or save a link. You can also drop files anywhere on this page.
            </EmptyState>
          )
        }
      />
    </>
  );
}
const FilterChip = ({ label, onClear }: { label: string; onClear: () => void }) => (
  <span className="inline-flex items-center gap-1 rounded-lg bg-accent py-1 pr-1 pl-3 text-sm text-accent-foreground">
    {label}
    <button
      type="button"
      aria-label={`Clear ${label}`}
      className="rounded p-1 hover:bg-foreground/10"
      onClick={onClear}
    >
      <X className="size-3.5" />
    </button>
  </span>
);

export const FavoritesPage = () => (
  <>
    <PageHeader title="Favorites" />
    <MemoryList
      filters={{ favorite: true }}
      empty={
        <EmptyState icon={Star} title="No favorites yet">
          Select the star on a memory to keep it close.
        </EmptyState>
      }
    />
  </>
);
export const ArchivePage = () => (
  <>
    <PageHeader title="Archive">
      Archived memories leave your main list but still show up in search.
    </PageHeader>
    <MemoryList
      filters={{ archived: true }}
      empty={<EmptyState icon={Archive} title="The archive is empty" />}
    />
  </>
);

export function TrashPage() {
  const list = useTrash();
  const [target, setTarget] = useState<MemoryListItemDto | null>(null);
  const restore = useMemoryAction((id: string) => api.post(`/memories/${id}/restore`), 'Restored');
  const remove = useMemoryAction(async (id: string) => {
    await api.delete(`/memories/${id}/permanent`);
    setTarget(null);
  }, 'Deleted forever');
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <PageHeader title="Trash">Memories are deleted forever 30 days after you move them here.</PageHeader>
      {list.isPending ? (
        <MemoryGridSkeleton />
      ) : list.error ? (
        <ErrorState error={list.error} retry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Trash2} title="The trash is empty" />
      ) : (
        <Card className="divide-y">
          {items.map((memory) => (
            <div key={memory.id} className="flex flex-wrap items-center gap-3 p-3 sm:px-4">
              <TypeIcon type={memory.type} />
              <div className="min-w-40 flex-1">
                <p className="truncate text-sm font-medium">{memory.title}</p>
                <p className="text-xs text-muted-foreground">
                  Deleted {memory.deletedAt && timeAgo(memory.deletedAt)}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                loading={restore.isPending && restore.variables === memory.id}
                onClick={() => restore.mutate(memory.id)}
              >
                Restore
              </Button>
              <Button size="sm" variant="danger" onClick={() => setTarget(memory)}>
                Delete forever
              </Button>
            </div>
          ))}
        </Card>
      )}
      <LoadMore
        hasMore={list.hasNextPage}
        loading={list.isFetchingNextPage}
        onLoad={() => void list.fetchNextPage()}
      />
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Delete this memory forever?"
        description={`“${target?.title ?? ''}”, its file and its versions will be deleted. This cannot be undone.`}
        action="Delete forever"
        loading={remove.isPending}
        onConfirm={() => target && remove.mutate(target.id)}
      />
    </>
  );
}
