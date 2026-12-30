'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  History,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Share2,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import Link from 'next/link';
import { useRouter, useParams } from '@/lib/navigation';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  EDITABLE_CONTENT_TYPES,
  type ConversationDto,
  type CreatedShareDto,
  type MemoryDetailDto,
} from '@memora/shared';
import { MemoryRow, useTrashMemory } from '@/components/memory/memory-card';
import { StatusProgress } from '@/components/memory/status';
import { TagInput } from '@/components/memory/tag-input';
import { TYPE_META, TypeIcon } from '@/components/memory/type-icon';
import { Markdown } from '@/components/markdown';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Field,
  Input,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Select,
  Skeleton,
  Switch,
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  useCollections,
  useMemory,
  useMemoryAction,
  useMemoryStatus,
  useRelated,
  useShares,
  useToggleFavorite,
  useVersions,
} from '@/lib/queries';
import { cn, formatBytes, formatDate, plural, safeHref, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';

export function MemoryDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  // The key resets edit mode and dialogs when moving between related memories.
  return <Detail key={id} id={id} />;
}

function Detail({ id }: { id: string }) {
  const { data: memory, isPending, error, refetch } = useMemory(id);
  const live = useMemoryStatus(memory);
  const [editing, setEditing] = useState(false);
  if (isPending)
    return (
      <div className="space-y-4" role="status" aria-label="Loading">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-80" />
      </div>
    );
  if (error) return <ErrorState error={error} retry={() => void refetch()} />;
  const status = live.data && memory.status !== 'completed' ? live.data.status : memory.status;
  return (
    <article>
      <Toolbar memory={memory} onEdit={() => setEditing(true)} />
      {editing ? (
        <EditForm memory={memory} onClose={() => setEditing(false)} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_17rem]">
          <div className="min-w-0 space-y-6">
            <header>
              <div className="flex items-start gap-3">
                <TypeIcon type={memory.type} className="mt-1" />
                <h1 className="min-w-0 text-2xl leading-tight font-semibold break-words sm:text-3xl">
                  {memory.title}
                </h1>
              </div>
              {memory.description && (
                <p className="mt-3 text-pretty text-muted-foreground">{memory.description}</p>
              )}
            </header>
            {memory.duplicateOf && (
              <p className="rounded-lg bg-muted px-3 py-2 text-sm">
                This has the same content as{' '}
                <Link
                  className="font-medium text-primary hover:underline"
                  href={`/app/memories/${memory.duplicateOf.id}`}
                >
                  {memory.duplicateOf.title}
                </Link>
                .
              </p>
            )}
            {status === 'failed' ? <Failed memory={memory} /> : <StatusProgress status={status} />}
            {memory.content ? (
              memory.type === 'note' ? (
                <Markdown>{memory.content}</Markdown>
              ) : (
                <section>
                  <h2 className="mb-2 text-sm font-medium text-muted-foreground">
                    Text found in this {memory.type === 'url' ? 'page' : 'file'}
                  </h2>
                  <div className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">
                    {memory.content}
                  </div>
                  {memory.contentTruncated && (
                    <p className="mt-4 text-sm text-muted-foreground">
                      Only the beginning is shown here. Search covers the whole document.
                    </p>
                  )}
                </section>
              )
            ) : null}
          </div>
          <aside className="space-y-6">
            <Facts memory={memory} />
            <Suggestions memory={memory} />
            <Related memory={memory} />
          </aside>
        </div>
      )}
    </article>
  );
}

function Failed({ memory }: { memory: MemoryDetailDto }) {
  const retry = useMemoryAction(() => api.post(`/memories/${memory.id}/retry`));
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/5 p-4"
    >
      <p className="min-w-52 flex-1 text-sm">{memory.processingError}</p>
      <Button size="sm" variant="outline" loading={retry.isPending} onClick={() => retry.mutate()}>
        <RotateCcw />
        Try again
      </Button>
    </div>
  );
}

function Toolbar({ memory, onEdit }: { memory: MemoryDetailDto; onEdit: () => void }) {
  const router = useRouter();
  const favorite = useToggleFavorite();
  const trash = useTrashMemory(() => router.push('/app/memories'));
  const archive = useMemoryAction(
    () => api.put(`/memories/${memory.id}/archive`, { value: !memory.isArchived }),
    memory.isArchived ? 'Moved out of the archive' : 'Archived',
  );
  const [dialog, setDialog] = useState<'share' | 'history' | null>(null);
  const ask = useMutation({
    mutationFn: () =>
      api.post<ConversationDto>('/conversations', {
        memoryIds: [memory.id],
        title: `About ${memory.title}`.slice(0, 120),
      }),
    onSuccess: (conversation) => router.push(`/app/assistant/${conversation.id}`),
  });
  return (
    <div className="mb-6 flex flex-wrap items-center gap-1">
      <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" asChild>
        <Link href="/app/memories">
          <ArrowLeft />
          Memories
        </Link>
      </Button>
      <div className="ml-auto flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label={memory.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          aria-pressed={memory.isFavorite}
          onClick={() => favorite.mutate({ id: memory.id, value: !memory.isFavorite })}
        >
          <Star className={cn(memory.isFavorite && 'fill-amber-400 text-amber-500')} />
        </Button>
        <CollectionMenu memory={memory} />
        <Button variant="ghost" size="icon" aria-label="Share" onClick={() => setDialog('share')}>
          <Share2 />
        </Button>
        <Button variant="outline" size="sm" onClick={onEdit}>
          <Pencil />
          Edit
        </Button>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem disabled={!memory.semanticReady} onSelect={() => ask.mutate()}>
              <MessagesSquare />
              Ask about this
            </MenuItem>
            <MenuItem onSelect={() => setDialog('history')}>
              <History />
              Version history
            </MenuItem>
            <MenuItem onSelect={() => archive.mutate()}>
              {memory.isArchived ? <ArchiveRestore /> : <Archive />}
              {memory.isArchived ? 'Unarchive' : 'Archive'}
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={() => trash.mutate(memory)}>
              <Trash2 />
              Move to trash
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <ShareDialog
        memory={memory}
        open={dialog === 'share'}
        onOpenChange={(open) => setDialog(open ? 'share' : null)}
      />
      <HistoryDialog
        memory={memory}
        open={dialog === 'history'}
        onOpenChange={(open) => setDialog(open ? 'history' : null)}
      />
    </div>
  );
}

function CollectionMenu({ memory }: { memory: MemoryDetailDto }) {
  const { data: collections = [] } = useCollections();
  const toggle = useMemoryAction(({ id, add }: { id: string; add: boolean }) =>
    add
      ? api.post(`/collections/${id}/memories`, { memoryIds: [memory.id] })
      : api.delete(`/collections/${id}/memories`, { memoryIds: [memory.id] }),
  );
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Add to a collection">
          <FolderPlus />
        </Button>
      </MenuTrigger>
      <MenuContent className="max-h-72 overflow-y-auto">
        {collections.length ? (
          collections.map((collection) => (
            <MenuCheckItem
              key={collection.id}
              checked={memory.collectionIds.includes(collection.id)}
              onCheckedChange={(add) => toggle.mutate({ id: collection.id, add: add === true })}
            >
              {collection.name}
            </MenuCheckItem>
          ))
        ) : (
          <p className="px-2.5 py-2 text-sm text-muted-foreground">
            You have no collections yet.{' '}
            <Link className="text-primary hover:underline" href="/app/collections">
              Create one
            </Link>
          </p>
        )}
      </MenuContent>
    </Menu>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-right break-words">{children}</dd>
  </div>
);
function Facts({ memory }: { memory: MemoryDetailDto }) {
  const open = useMutation({
    mutationFn: async () => {
      // The tab must open during the click, or browsers block it as a pop-up.
      const tab = window.open('about:blank', '_blank');
      try {
        const { url } = await api.get<{ url: string }>(`/memories/${memory.id}/file`);
        if (tab) {
          tab.opener = null;
          tab.location.href = url;
        } else window.location.assign(url);
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
  });
  const href = safeHref(memory.sourceUrl);
  return (
    <section className="space-y-4">
      <dl className="space-y-2">
        <Row label="Type">{TYPE_META[memory.type].label}</Row>
        {memory.category && (
          <Row label="Category">
            <Link
              className="hover:text-primary hover:underline"
              href={`/app/memories?category=${encodeURIComponent(memory.category)}`}
            >
              {memory.category}
            </Link>
          </Row>
        )}
        <Row label="Saved">{formatDate(memory.createdAt)}</Row>
        {memory.updatedAt !== memory.createdAt && <Row label="Updated">{timeAgo(memory.updatedAt)}</Row>}
        {memory.file && (
          <Row label="Size">
            {formatBytes(memory.file.sizeBytes)}
            {memory.file.pageCount ? `, ${plural(memory.file.pageCount, 'page')}` : ''}
          </Row>
        )}
      </dl>
      {memory.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {memory.tags.map((tag) => (
            <Link key={tag} href={`/app/memories?tag=${encodeURIComponent(tag)}`}>
              <Badge className="py-1 hover:text-foreground">{tag}</Badge>
            </Link>
          ))}
        </div>
      )}
      {memory.file && (
        <Button variant="outline" className="w-full" loading={open.isPending} onClick={() => open.mutate()}>
          <Download />
          Open original file
        </Button>
      )}
      {href && (
        <Button variant="outline" className="w-full" asChild>
          <a href={href} target="_blank" rel="noopener noreferrer">
            <ExternalLink />
            Open web page
          </a>
        </Button>
      )}
    </section>
  );
}

function Suggestions({ memory }: { memory: MemoryDetailDto }) {
  const consent = useAuth((state) => state.user?.aiConsent);
  const generate = useMemoryAction(() => api.post(`/memories/${memory.id}/suggestions`));
  const apply = useMemoryAction(
    (body: object) => api.post(`/memories/${memory.id}/suggestions/apply`, body),
    'Applied',
  );
  if (!consent || !memory.content) return null;
  const { ai } = memory;
  const newTags = ai?.tags.filter((tag) => !memory.tags.includes(tag)) ?? [];
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <Sparkles className="size-4 text-primary" aria-hidden />
        AI suggestions
      </h2>
      {ai ? (
        <div className="mt-3 space-y-4 text-sm">
          <div>
            <p className="leading-relaxed">{ai.summary}</p>
            {memory.description !== ai.summary && (
              <Button
                size="sm"
                variant="soft"
                className="mt-2"
                onClick={() => apply.mutate({ useSummaryAsDescription: true })}
              >
                Use as description
              </Button>
            )}
          </div>
          {ai.category && ai.category !== memory.category && (
            <div>
              <p className="text-xs text-muted-foreground">Category</p>
              <Button
                size="sm"
                variant="soft"
                className="mt-1 h-auto min-h-8 whitespace-normal"
                onClick={() => apply.mutate({ category: ai.category })}
              >
                {ai.category}
              </Button>
            </div>
          )}
          {newTags.length > 0 && (
            <div>
              <p className="text-xs text-muted-foreground">Select tags to add</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {newTags.map((tag) => (
                  <Button
                    key={tag}
                    size="sm"
                    variant="soft"
                    className="h-7 px-2 text-xs"
                    onClick={() => apply.mutate({ tags: [tag] })}
                  >
                    {tag}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {ai.keywords.length > 0 && (
            <p className="text-xs text-muted-foreground">Keywords: {ai.keywords.join(', ')}</p>
          )}
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Get a summary, category and tags. Nothing changes until you accept.
          </p>
          <Button
            size="sm"
            variant="soft"
            className="mt-3"
            loading={generate.isPending}
            onClick={() => generate.mutate()}
          >
            Suggest
          </Button>
        </>
      )}
    </Card>
  );
}
function Related({ memory }: { memory: MemoryDetailDto }) {
  const { data } = useRelated(memory.id, memory.semanticReady);
  if (!data?.length) return null;
  return (
    <section>
      <h2 className="mb-1 px-2 text-sm font-medium">Related memories</h2>
      {data.map((item) => (
        <MemoryRow key={item.id} memory={item} detail={item.excerpt} />
      ))}
    </section>
  );
}

const editSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(200, 'Use at most 200 characters'),
  description: z.string().trim().max(1000, 'Use at most 1,000 characters'),
  category: z.string().trim().max(60, 'Use at most 60 characters'),
  tags: z.array(z.string()),
  content: z.string().max(500_000),
});
function EditForm({ memory, onClose }: { memory: MemoryDetailDto; onClose: () => void }) {
  const editable = EDITABLE_CONTENT_TYPES.includes(memory.type) && Boolean(memory.content);
  const client = useQueryClient();
  const [leave, setLeave] = useState(false);
  const form = useForm({
    resolver: zodResolver(editSchema),
    defaultValues: {
      title: memory.title,
      description: memory.description,
      category: memory.category,
      tags: memory.tags,
      content: memory.content,
    },
  });
  const { errors, isDirty } = form.formState;
  const save = useMemoryAction(async ({ content, ...values }: z.infer<typeof editSchema>) => {
    if (editable && !content.trim()) {
      form.setError('content', { message: 'Write something first' });
      throw new Error('The note is empty');
    }
    const next = await api.patch<MemoryDetailDto>(`/memories/${memory.id}`, {
      ...values,
      ...(editable ? { content } : {}),
    });
    client.setQueryData(['memories', 'detail', memory.id], next);
    onClose();
  }, 'Saved');
  return (
    <form
      className="mx-auto max-w-3xl space-y-4"
      noValidate
      onSubmit={form.handleSubmit((values) => save.mutate(values))}
    >
      <h1 className="text-xl font-semibold">Edit memory</h1>
      <Field label="Title" error={errors.title?.message}>
        {(props) => <Input {...props} {...form.register('title')} />}
      </Field>
      <Field label="Description" error={errors.description?.message}>
        {(props) => <Textarea {...props} rows={2} {...form.register('description')} />}
      </Field>
      {editable && (
        <Field
          label="Content"
          error={errors.content?.message}
          hint="Markdown works here. Earlier versions are kept."
        >
          {(props) => <Textarea {...props} rows={16} {...form.register('content')} />}
        </Field>
      )}
      <Field label="Category" error={errors.category?.message}>
        {(props) => <Input {...props} {...form.register('category')} />}
      </Field>
      <Field label="Tags">
        {(props) => (
          <Controller
            control={form.control}
            name="tags"
            render={({ field }) => <TagInput id={props.id} value={field.value} onChange={field.onChange} />}
          />
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => (isDirty ? setLeave(true) : onClose())}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending} disabled={!isDirty}>
          Save changes
        </Button>
      </div>
      <ConfirmDialog
        open={leave}
        onOpenChange={setLeave}
        title="Discard your changes?"
        description="Your edits to this memory have not been saved."
        action="Discard"
        onConfirm={onClose}
      />
    </form>
  );
}

function ShareDialog({
  memory,
  open,
  onOpenChange,
}: {
  memory: MemoryDetailDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: shares = [] } = useShares(memory.id, open);
  const client = useQueryClient();
  const [days, setDays] = useState('30');
  const [includeFile, setIncludeFile] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const refresh = () => client.invalidateQueries({ queryKey: ['shares', memory.id] });
  const create = useMutation({
    mutationFn: () =>
      api.post<CreatedShareDto>(`/memories/${memory.id}/shares`, {
        expiresInDays: days === 'never' ? null : Number(days),
        includeFile,
      }),
    onSuccess: (share) => {
      setCreated(share.url);
      setCopied(false);
      return refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/shares/${id}`),
    onSuccess: () => {
      toast.success('Link turned off');
      return refresh();
    },
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created ?? '');
      setCopied(true);
    } catch {
      toast.error('Copying was blocked. Select the link and copy it yourself.');
    }
  };
  const active = shares.filter(
    (share) => !share.revokedAt && (!share.expiresAt || new Date(share.expiresAt) > new Date()),
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setCreated(null);
      }}
      title="Share this memory"
      description="Anyone with the link can read the title, description, tags and content, including later edits."
    >
      {created ? (
        <div>
          <div className="flex gap-2">
            <Input
              readOnly
              aria-label="Share link"
              value={created}
              onFocus={(event) => event.target.select()}
            />
            <Button onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Copy it now. For your safety, this link is not shown again.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>Link works for</span>
            <Select
              label="Link works for"
              value={days}
              onValueChange={setDays}
              options={[
                { value: '1', label: '1 day' },
                { value: '7', label: '7 days' },
                { value: '30', label: '30 days' },
                { value: 'never', label: 'Until I turn it off' },
              ]}
            />
          </div>
          {memory.file && (
            <label className="flex items-center justify-between gap-3 text-sm">
              Include the original file
              <Switch checked={includeFile} onCheckedChange={setIncludeFile} />
            </label>
          )}
          <Button className="w-full" loading={create.isPending} onClick={() => create.mutate()}>
            Create link
          </Button>
        </div>
      )}
      {active.length > 0 && (
        <div className="mt-6 border-t pt-4">
          <h3 className="text-sm font-medium">Active links</h3>
          <ul className="mt-2 divide-y">
            {active.map((share) => (
              <li key={share.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span>
                  <span className="block">Created {timeAgo(share.createdAt)}</span>
                  <span className="text-xs text-muted-foreground">
                    {plural(share.viewCount, 'view')},{' '}
                    {share.expiresAt ? `ends ${formatDate(share.expiresAt)}` : 'no end date'}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="danger"
                  loading={revoke.isPending && revoke.variables === share.id}
                  onClick={() => revoke.mutate(share.id)}
                >
                  Turn off
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}

function HistoryDialog({
  memory,
  open,
  onOpenChange,
}: {
  memory: MemoryDetailDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data, isPending } = useVersions(memory.id, open);
  const restore = useMemoryAction(async (version: number) => {
    await api.post(`/memories/${memory.id}/versions/${version}/restore`);
    onOpenChange(false);
  }, 'Version restored');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Version history"
      description="The last 20 versions are kept. Restoring one saves the current text as a new version."
      className="max-w-2xl"
    >
      {isPending ? (
        <Skeleton className="h-24" />
      ) : !data?.length ? (
        <p className="text-sm text-muted-foreground">No earlier versions. They appear here after you edit.</p>
      ) : (
        <ul className="space-y-3">
          {data.map((version) => (
            <li key={version.id} className="rounded-xl border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{version.title}</p>
                  <p className="text-xs text-muted-foreground">Replaced {timeAgo(version.createdAt)}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  loading={restore.isPending && restore.variables === version.version}
                  onClick={() => restore.mutate(version.version)}
                >
                  Restore
                </Button>
              </div>
              {(version.content || version.description) && (
                <p className="mt-2 max-h-40 overflow-y-auto text-sm break-words whitespace-pre-wrap text-muted-foreground">
                  {version.content || version.description}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
