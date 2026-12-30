import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Link2,
  Loader2,
  NotebookPen,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';
import { Controller, useForm } from 'react-hook-form';
import { useRouter } from '@/lib/navigation';
import { toast } from 'sonner';
import { z } from 'zod';
import { UPLOAD_ACCEPT, type MemoryDetailDto } from '@memora/shared';
import {
  Button,
  Dialog,
  Field,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from '@/components/ui';
import { api, messageOf } from '@/lib/api';
import { useConfig, useMemoryAction, useRefreshMemories } from '@/lib/queries';
import { cn, formatBytes } from '@/lib/utils';
import { useUi, type AddTab } from '@/stores/ui';
import { TagInput } from './tag-input';

export function AddDialog() {
  const { add, openAdd, closeAdd } = useUi();
  return (
    <Dialog
      open={add.open}
      onOpenChange={(open) => !open && closeAdd()}
      title="Add a memory"
      className="max-w-xl"
    >
      <Tabs
        value={add.tab}
        onValueChange={(tab) => openAdd(tab as AddTab, { collectionId: add.collectionId })}
      >
        <TabsList className="mb-5 grid grid-cols-3">
          <TabsTrigger value="note">
            <NotebookPen />
            Note
          </TabsTrigger>
          <TabsTrigger value="file">
            <FileText />
            Files
          </TabsTrigger>
          <TabsTrigger value="link">
            <Link2 />
            Link
          </TabsTrigger>
        </TabsList>
        <TabsContent value="note">
          <NoteForm collectionId={add.collectionId} />
        </TabsContent>
        <TabsContent value="file">
          <FileForm initial={add.files} collectionId={add.collectionId} />
        </TabsContent>
        <TabsContent value="link">
          <LinkForm collectionId={add.collectionId} />
        </TabsContent>
      </Tabs>
    </Dialog>
  );
}

const noteSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(200, 'Use at most 200 characters'),
  content: z.string().min(1, 'Write something first').max(500_000, 'This note is too long'),
  category: z.string().trim().max(60, 'Use at most 60 characters'),
  tags: z.array(z.string()),
});
function NoteForm({ collectionId }: { collectionId?: string }) {
  const close = useUi((state) => state.closeAdd);
  const router = useRouter();
  const form = useForm({
    resolver: zodResolver(noteSchema),
    defaultValues: { title: '', content: '', category: '', tags: [] as string[] },
  });
  const { errors } = form.formState;
  const save = useMemoryAction(async (values: z.infer<typeof noteSchema>) => {
    const memory = await api.post<MemoryDetailDto>('/memories', {
      type: 'note',
      ...values,
      collectionIds: collectionId ? [collectionId] : [],
    });
    close();
    toast.success('Note saved', {
      action: { label: 'Open', onClick: () => router.push(`/app/memories/${memory.id}`) },
    });
  });
  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))}>
      <Field label="Title" error={errors.title?.message}>
        {(props) => <Input {...props} autoFocus {...form.register('title')} />}
      </Field>
      <Field label="Note" error={errors.content?.message} hint="Markdown works here.">
        {(props) => <Textarea {...props} rows={9} {...form.register('content')} />}
      </Field>
      <Field label="Category" error={errors.category?.message}>
        {(props) => <Input {...props} placeholder="Optional" {...form.register('category')} />}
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
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          Save note
        </Button>
      </div>
    </form>
  );
}

const linkSchema = z.object({
  sourceUrl: z
    .string()
    .trim()
    .min(1, 'Paste an address')
    .transform((value) => (/^https?:\/\//i.test(value) ? value : `https://${value}`))
    .pipe(z.url('Enter a valid web address')),
});
function LinkForm({ collectionId }: { collectionId?: string }) {
  const close = useUi((state) => state.closeAdd);
  const form = useForm({ resolver: zodResolver(linkSchema), defaultValues: { sourceUrl: '' } });
  const save = useMemoryAction(async (values: z.infer<typeof linkSchema>) => {
    await api.post('/memories', {
      type: 'url',
      ...values,
      collectionIds: collectionId ? [collectionId] : [],
    });
    close();
  }, 'Link saved. Reading the page now.');
  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => save.mutate(values))}>
      <Field
        label="Web address"
        error={form.formState.errors.sourceUrl?.message}
        hint="Memora saves the title and the article text. Pages behind a login cannot be read."
      >
        {(props) => (
          <Input
            {...props}
            type="url"
            inputMode="url"
            autoFocus
            placeholder="https://"
            {...form.register('sourceUrl')}
          />
        )}
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          Save link
        </Button>
      </div>
    </form>
  );
}

interface Upload {
  id: number;
  file: File;
  state: 'uploading' | 'done' | 'failed';
  error?: string;
}
let nextId = 0;
function FileForm({ initial, collectionId }: { initial: File[]; collectionId?: string }) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  // The host decides: Vercel accepts less than a server of your own.
  const maxMb = useConfig().data?.maxUploadMb ?? 4;
  const refresh = useRefreshMemories();
  const close = useUi((state) => state.closeAdd);
  const started = useRef(false);

  const start = async (files: File[]) => {
    const items = files.map((file): Upload => ({ id: nextId++, file, state: 'uploading' }));
    setUploads((list) => [...list, ...items]);
    const finish = (id: number, change: Partial<Upload>) =>
      setUploads((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));
    // One at a time keeps slow connections usable and stays inside the upload limit.
    for (const item of items) {
      const body = new FormData();
      body.append('file', item.file);
      try {
        const memory = await api.request<MemoryDetailDto>('/memories/upload', { method: 'POST', body });
        if (collectionId) await api.post(`/collections/${collectionId}/memories`, { memoryIds: [memory.id] });
        finish(item.id, { state: 'done' });
      } catch (error) {
        finish(item.id, { state: 'failed', error: messageOf(error) });
      }
    }
    await refresh();
  };
  const reject = (rejections: FileRejection[]) =>
    setUploads((list) => [
      ...list,
      ...rejections.map(({ file, errors }): Upload => ({
        id: nextId++,
        file,
        state: 'failed',
        error:
          errors[0]?.code === 'file-too-large'
            ? `Files can be up to ${maxMb} MB`
            : 'This file type is not supported',
      })),
    ]);
  useEffect(() => {
    // Files dropped on the page arrive here. The guard stops React's development double-run.
    if (initial.length && !started.current) {
      started.current = true;
      void start(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDropAccepted: (files) => void start(files),
    onDropRejected: reject,
    accept: UPLOAD_ACCEPT,
    maxSize: maxMb * 1024 * 1024,
  });
  const busy = uploads.some((item) => item.state === 'uploading');
  return (
    <div>
      <div
        {...getRootProps({
          className: cn(
            'flex cursor-pointer flex-col items-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors hover:bg-muted',
            isDragActive && 'border-primary bg-accent',
          ),
        })}
      >
        <input {...getInputProps({ 'aria-label': 'Choose files' })} />
        <UploadCloud className="mb-3 size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden />
        <p className="text-sm font-medium">
          {isDragActive ? 'Drop to upload' : 'Drop files here, or click to choose'}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          PDF, DOCX, PNG, JPG, WebP, TXT or MD, up to {maxMb} MB each
        </p>
      </div>
      {uploads.length > 0 && (
        <ul className="mt-4 max-h-56 space-y-1 overflow-y-auto" aria-live="polite">
          {uploads.map((item) => (
            <li key={item.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm">
              {item.state === 'uploading' ? (
                <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-label="Uploading" />
              ) : item.state === 'done' ? (
                <CheckCircle2 className="size-4 shrink-0 text-primary" aria-label="Uploaded" />
              ) : (
                <AlertCircle className="size-4 shrink-0 text-danger" aria-label="Failed" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.file.name}</span>
                {item.error && <span className="block text-xs text-danger">{item.error}</span>}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatBytes(item.file.size)}
              </span>
              {item.state === 'failed' && (
                <button
                  type="button"
                  aria-label={`Dismiss ${item.file.name}`}
                  className="rounded p-1 hover:bg-muted"
                  onClick={() => setUploads((list) => list.filter((other) => other.id !== item.id))}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 flex justify-end">
        <Button variant={uploads.length ? 'primary' : 'outline'} onClick={close} disabled={busy}>
          {uploads.length ? 'Done' : 'Cancel'}
        </Button>
      </div>
    </div>
  );
}
