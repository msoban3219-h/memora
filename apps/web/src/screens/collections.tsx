'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FolderClosed, FolderMinus, MessagesSquare, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import Link from 'next/link';
import { useRouter, useParams } from '@/lib/navigation';
import { toast } from 'sonner';
import type { z } from 'zod';
import {
  COLLECTION_COLORS,
  collectionSchema,
  type CollectionDto,
  type ConversationDto,
} from '@memora/shared';
import { TYPE_META } from '@/components/memory/type-icon';
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  MenuItem,
  PageHeader,
  Skeleton,
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import { useCollection, useCollections, useMemoryAction } from '@/lib/queries';
import { cn, formatDate, plural } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { showErrors } from './auth';
import { MemoryList } from './memories';

const COLORS: Record<CollectionDto['color'], string> = {
  slate: 'oklch(0.6 0.03 240)',
  teal: 'oklch(0.62 0.1 182)',
  blue: 'oklch(0.6 0.14 250)',
  violet: 'oklch(0.6 0.15 295)',
  rose: 'oklch(0.63 0.17 10)',
  amber: 'oklch(0.72 0.13 75)',
};
const FolderIcon = ({ color }: { color: CollectionDto['color'] }) => (
  <FolderClosed
    className="size-6 shrink-0"
    style={{ color: COLORS[color], fill: `color-mix(in oklab, ${COLORS[color]} 22%, transparent)` }}
    aria-hidden
  />
);

export function CollectionsPage() {
  const { data, isPending, error, refetch } = useCollections();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title="Collections"
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus />
            New collection
          </Button>
        }
      >
        Group memories around a course, project or idea. A memory can be in several collections.
      </PageHeader>
      {isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-28" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState
          icon={FolderClosed}
          title="No collections yet"
          action={<Button onClick={() => setCreating(true)}>Create a collection</Button>}
        >
          For example University, Job preparation or Business ideas.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((collection) => (
            <li key={collection.id}>
              <Card className="relative flex h-full gap-3 p-4 focus-within:border-ring hover:border-muted-foreground/40">
                <FolderIcon color={collection.color} />
                <div className="min-w-0">
                  <h2 className="font-medium">
                    <Link
                      href={`/app/collections/${collection.id}`}
                      className="break-words outline-none after:absolute after:inset-0"
                    >
                      {collection.name}
                    </Link>
                  </h2>
                  {collection.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                      {collection.description}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {plural(collection.memoryCount, 'memory', 'memories')}
                  </p>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <CollectionDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function CollectionDialog({
  open,
  onOpenChange,
  collection,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collection?: CollectionDto;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={collection ? 'Edit collection' : 'New collection'}
      className="max-w-md"
    >
      <CollectionForm collection={collection} onDone={() => onOpenChange(false)} />
    </Dialog>
  );
}
function CollectionForm({ collection, onDone }: { collection?: CollectionDto; onDone: () => void }) {
  const client = useQueryClient();
  const form = useForm<z.input<typeof collectionSchema>, unknown, z.output<typeof collectionSchema>>({
    resolver: zodResolver(collectionSchema),
    defaultValues: {
      name: collection?.name ?? '',
      description: collection?.description ?? '',
      color: collection?.color ?? 'teal',
    },
  });
  const { errors } = form.formState;
  const save = useMutation({
    mutationFn: (values: z.output<typeof collectionSchema>) =>
      collection ? api.patch(`/collections/${collection.id}`, values) : api.post('/collections', values),
    onSuccess: () => {
      onDone();
      return client.invalidateQueries({ queryKey: ['collections'] });
    },
    onError: (error) =>
      showErrors(
        (error as { code?: string }).code === 'DUPLICATE'
          ? new Error('You already have a collection with this name')
          : error,
        form.setError,
      ),
  });
  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))}>
      <Field label="Name" error={errors.name?.message ?? errors.root?.message}>
        {(props) => <Input {...props} autoFocus maxLength={60} {...form.register('name')} />}
      </Field>
      <Field label="Description" error={errors.description?.message}>
        {(props) => (
          <Textarea
            {...props}
            rows={2}
            maxLength={300}
            placeholder="Optional"
            {...form.register('description')}
          />
        )}
      </Field>
      <Controller
        control={form.control}
        name="color"
        render={({ field }) => (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Color</legend>
            <div className="flex gap-2">
              {COLLECTION_COLORS.map((color) => (
                <label key={color} className="cursor-pointer">
                  <input
                    type="radio"
                    className="peer sr-only"
                    name={field.name}
                    checked={field.value === color}
                    onChange={() => field.onChange(color)}
                    aria-label={color}
                  />
                  <span
                    className={cn(
                      'block size-8 rounded-full ring-offset-2 ring-offset-raised peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring',
                    )}
                    style={{ backgroundColor: COLORS[color] }}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        )}
      />
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          {collection ? 'Save' : 'Create'}
        </Button>
      </div>
    </form>
  );
}

export function CollectionPage() {
  const { id = '' } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, isPending, error, refetch } = useCollection(id);
  const aiConsent = useAuth((state) => state.user?.aiConsent);
  const openAdd = useUi((state) => state.openAdd);
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const remove = useMemoryAction(async () => {
    await api.delete(`/collections/${id}`);
    toast.success('Collection deleted');
    router.replace('/app/collections');
  });
  const take = useMemoryAction(
    (memoryId: string) => api.delete(`/collections/${id}/memories`, { memoryIds: [memoryId] }),
    'Removed from this collection',
  );
  const ask = useMutation({
    mutationFn: () => api.post<ConversationDto>('/conversations', { collectionId: id }),
    onSuccess: (conversation) => router.push(`/app/assistant/${conversation.id}`),
  });
  if (isPending) return <Skeleton className="h-60" />;
  if (error) return <ErrorState error={error} retry={() => void refetch()} />;
  return (
    <>
      <Button variant="ghost" size="sm" className="mb-3 -ml-2 text-muted-foreground" asChild>
        <Link href="/app/collections">
          <ArrowLeft />
          Collections
        </Link>
      </Button>
      <PageHeader
        title={data.name}
        actions={
          <>
            {aiConsent && data.memoryCount > 0 && (
              <Button variant="outline" loading={ask.isPending} onClick={() => ask.mutate()}>
                <MessagesSquare />
                Ask
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              aria-label="Edit collection"
              onClick={() => setDialog('edit')}
            >
              <Pencil />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Delete collection"
              onClick={() => setDialog('delete')}
            >
              <Trash2 />
            </Button>
            <Button onClick={() => openAdd('note', { collectionId: id })}>
              <Plus />
              Add
            </Button>
          </>
        }
      >
        {data.description}
      </PageHeader>
      {data.memoryCount > 0 && (
        <p className="mb-5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          {data.stats.byType.map((item) => (
            <span key={item.type}>
              {item.count} × {TYPE_META[item.type].label}
            </span>
          ))}
          {data.stats.lastAddedAt && <span>Latest from {formatDate(data.stats.lastAddedAt)}</span>}
          {data.stats.topTags.length > 0 && (
            <span>
              Top tags:{' '}
              {data.stats.topTags
                .slice(0, 4)
                .map((item) => item.tag)
                .join(', ')}
            </span>
          )}
        </p>
      )}
      <MemoryList
        filters={{ collectionId: id }}
        extra={(memory) => (
          <MenuItem onSelect={() => take.mutate(memory.id)}>
            <FolderMinus />
            Remove from collection
          </MenuItem>
        )}
        empty={
          <EmptyState
            icon={FolderClosed}
            title="This collection is empty"
            action={<Button onClick={() => openAdd('note', { collectionId: id })}>Add a memory</Button>}
          >
            Add something new, or open an existing memory and choose the folder button.
          </EmptyState>
        }
      />
      <CollectionDialog
        open={dialog === 'edit'}
        onOpenChange={(open) => setDialog(open ? 'edit' : null)}
        collection={data}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(open) => setDialog(open ? 'delete' : null)}
        title={`Delete “${data.name}”?`}
        description="The memories inside are kept. Only the collection is deleted."
        action="Delete collection"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
