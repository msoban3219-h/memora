'use client';

import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query';
import {
  ArrowUp,
  FileSearch,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Square,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useParams } from '@/lib/navigation';
import { splitAnswer, type CitationDto, type ConversationDto, type MessageDto } from '@memora/shared';
import { Markdown } from '@/components/markdown';
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Select,
  Spinner,
  Textarea,
} from '@/components/ui';
import { ApiError, api, messageOf } from '@/lib/api';
import { useCollections, useConfig, useConversations } from '@/lib/queries';
import { cn, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';

export function AssistantPage() {
  const user = useAuth((state) => state.user);
  const { id } = useParams<{ id?: string }>();
  const { data: config } = useConfig();
  // Without a key on the server, turning AI on in Settings would not help, so this comes first.
  if (config && !config.aiAvailable && !id) {
    return (
      <EmptyState icon={MessagesSquare} title="The assistant is not set up yet">
        {process.env.NODE_ENV !== 'production' ? (
          <>
            Add your Gemini key to <code>GEMINI_API_KEY</code> in the <code>.env</code> file and save it. This
            page updates by itself. Notes, files and keyword search work without it.
          </>
        ) : (
          'AI features are not available on this server. Notes, files and keyword search still work.'
        )}
      </EmptyState>
    );
  }
  if (!user?.aiConsent) {
    return (
      <EmptyState
        icon={MessagesSquare}
        title="The assistant is turned off"
        action={
          <Button asChild>
            <Link href="/app/settings/ai">Review AI settings</Link>
          </Button>
        }
      >
        To answer questions, Memora sends the relevant parts of your memories to Google Gemini. You can turn
        this on in Settings.
      </EmptyState>
    );
  }
  return (
    <div className="lg:grid lg:grid-cols-[14rem_1fr] lg:gap-8">
      <ConversationList activeId={id} />
      <Chat id={id} />
    </div>
  );
}

function ConversationList({ activeId }: { activeId?: string }) {
  const { data } = useConversations();
  const router = useRouter();
  const client = useQueryClient();
  const [renaming, setRenaming] = useState<ConversationDto | null>(null);
  const [deleting, setDeleting] = useState<ConversationDto | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['conversations'] });
  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api.patch(`/conversations/${id}`, { title }),
    onSuccess: () => {
      setRenaming(null);
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/conversations/${id}`),
    onSuccess: (_, id) => {
      setDeleting(null);
      if (id === activeId) router.push('/app/assistant');
      return refresh();
    },
  });
  const items = data?.items ?? [];
  return (
    <aside className="mb-4 lg:sticky lg:top-20 lg:mb-0 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
      <Button variant="outline" className="w-full" asChild>
        <Link href="/app/assistant">
          <Plus />
          New conversation
        </Link>
      </Button>
      {items.length > 0 && (
        <Select
          className="mt-2 w-full lg:hidden"
          label="Conversation"
          value={activeId ?? 'new'}
          onValueChange={(value) =>
            router.push(value === 'new' ? '/app/assistant' : `/app/assistant/${value}`)
          }
          options={[
            { value: 'new', label: 'New conversation' },
            ...items.map((item) => ({ value: item.id, label: item.title.slice(0, 50) })),
          ]}
        />
      )}
      <ul className="mt-4 hidden space-y-0.5 lg:block">
        {items.map((item) => (
          <li
            key={item.id}
            className={cn(
              'group flex items-center rounded-lg pr-1 text-sm',
              item.id === activeId ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
            )}
          >
            <Link
              href={`/app/assistant/${item.id}`}
              aria-current={item.id === activeId ? 'page' : undefined}
              className="min-w-0 flex-1 truncate rounded-lg py-2 pl-2.5"
              title={`${item.title}, ${timeAgo(item.lastMessageAt)}`}
            >
              {item.title}
            </Link>
            <Menu>
              <MenuTrigger
                className="rounded p-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
                aria-label={`Actions for ${item.title}`}
              >
                <MoreHorizontal className="size-4" />
              </MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => setRenaming(item)}>
                  <Pencil />
                  Rename
                </MenuItem>
                <MenuItem danger onSelect={() => setDeleting(item)}>
                  <Trash2 />
                  Delete
                </MenuItem>
              </MenuContent>
            </Menu>
          </li>
        ))}
      </ul>
      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        title="Rename conversation"
        className="max-w-sm"
      >
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const title = String(new FormData(event.currentTarget).get('title')).trim();
            if (renaming && title) rename.mutate({ id: renaming.id, title });
          }}
        >
          <Input name="title" aria-label="Title" defaultValue={renaming?.title} maxLength={120} required />
          <Button type="submit" loading={rename.isPending}>
            Save
          </Button>
        </form>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this conversation?"
        description="The questions and answers will be deleted. Your memories stay."
        action="Delete"
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </aside>
  );
}

interface Live {
  question: string;
  answer: string;
  citations: CitationDto[];
}
const EXAMPLES = [
  'Summarise the last document I uploaded',
  'What did I save this week?',
  'What are the main ideas in my notes?',
];

function Chat({ id }: { id?: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const [live, setLive] = useState<Live | null>(null);
  const [problem, setProblem] = useState<{ message: string; question: string } | null>(null);
  const [collectionId, setCollectionId] = useState('all');
  const { data: collections = [] } = useCollections();
  const abort = useRef<AbortController | null>(null);
  const activeId = useRef(id);
  const bottom = useRef<HTMLDivElement>(null);
  const messagesKey = (conversationId: string) => ['messages', conversationId];
  const history = useQuery({
    queryKey: messagesKey(id ?? ''),
    queryFn: () => api.page<MessageDto>(`/conversations/${id}/messages`, { limit: 60 }),
    enabled: Boolean(id),
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    // Opening another conversation stops the current answer. Creating one mid-question does not.
    if (activeId.current !== id) {
      abort.current?.abort();
      setLive(null);
      setProblem(null);
    }
    activeId.current = id;
  }, [id]);
  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback(
    async (question: string) => {
      const controller = new AbortController();
      abort.current?.abort();
      abort.current = controller;
      setProblem(null);
      setLive({ question, answer: '', citations: [] });
      let conversationId = id;
      try {
        if (!conversationId) {
          const created = await api.post<ConversationDto>(
            '/conversations',
            collectionId === 'all' ? {} : { collectionId },
          );
          if (controller.signal.aborted) return;
          conversationId = created.id;
          activeId.current = created.id;
          router.replace(`/app/assistant/${created.id}`);
        }
        for await (const event of api.ask(conversationId, question, controller.signal)) {
          if (event.type === 'sources') setLive((state) => state && { ...state, citations: event.citations });
          else if (event.type === 'delta')
            setLive((state) => state && { ...state, answer: state.answer + event.text });
          else if (event.type === 'error') throw new ApiError(0, event.code, event.message);
        }
      } catch (error) {
        if (!controller.signal.aborted) setProblem({ message: messageOf(error), question });
      } finally {
        // A stopped answer is saved a moment after the connection closes.
        if (controller.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 400));
        if (conversationId) await client.invalidateQueries({ queryKey: messagesKey(conversationId) });
        void client.invalidateQueries({ queryKey: ['conversations'] });
        if (abort.current === controller) {
          abort.current = null;
          setLive(null);
        }
      }
    },
    [client, collectionId, id, router],
  );

  // A question typed in the command palette arrives here once.
  const incoming = useUi((state) => state.question);
  useEffect(() => {
    // It starts a new conversation, so wait until the previous one is closed.
    if (!incoming || id) return;
    const timer = setTimeout(() => {
      useUi.setState({ question: null });
      void ask(incoming);
    });
    return () => clearTimeout(timer);
  }, [ask, id, incoming]);

  const saved = history.data?.items ?? [];
  // While streaming, the server has already saved the question, so it must not appear twice.
  const messages = live && saved[saved.length - 1]?.role === 'user' ? saved.slice(0, -1) : saved;
  const count = messages.length;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [count, live?.question, live?.answer.length]);

  return (
    <div className="flex min-h-[calc(100dvh-13rem)] min-w-0 flex-col lg:min-h-[calc(100dvh-7.5rem)]">
      <h1 className="sr-only">AI assistant</h1>
      <div className="flex-1 space-y-8 pb-6">
        {id && history.isPending && !live ? (
          <Spinner />
        ) : history.error ? (
          <ErrorState error={history.error} retry={() => void history.refetch()} />
        ) : (
          count === 0 &&
          !live && (
            <div className="mx-auto max-w-lg pt-8 text-center sm:pt-16">
              <FileSearch className="mx-auto size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden />
              <h2 className="mt-4 text-xl font-semibold">What do you want to remember?</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Answers use only what you saved and link to the source.
              </p>
              <div className="mt-6 flex flex-col items-center gap-2">
                {EXAMPLES.map((example) => (
                  <Button
                    key={example}
                    variant="outline"
                    className="h-auto min-h-9 whitespace-normal"
                    onClick={() => void ask(example)}
                  >
                    {example}
                  </Button>
                ))}
              </div>
            </div>
          )
        )}
        {messages.map((message) =>
          message.role === 'user' ? (
            <Question key={message.id}>{message.content}</Question>
          ) : (
            <Answer
              key={message.id}
              content={message.content}
              citations={message.citations}
              status={message.status}
            />
          ),
        )}
        {live && (
          <>
            <Question>{live.question}</Question>
            {live.answer ? (
              <Answer content={live.answer} citations={live.citations} streaming />
            ) : (
              <p role="status" className="animate-pulse text-sm text-muted-foreground">
                {live.citations.length ? 'Reading your sources' : 'Searching your memories'}
              </p>
            )}
          </>
        )}
        {problem && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger/5 p-4 text-sm"
          >
            <span>{problem.message}</span>
            <Button size="sm" variant="outline" onClick={() => void ask(problem.question)}>
              Try again
            </Button>
          </div>
        )}
        <div ref={bottom} className="scroll-mb-40" />
      </div>
      <Composer
        busy={live !== null}
        onAsk={(question) => void ask(question)}
        onStop={() => abort.current?.abort()}
        scope={
          !id && collections.length > 0 ? (
            <Select
              label="Search in"
              value={collectionId}
              onValueChange={setCollectionId}
              className="h-8 border-0 bg-transparent px-2 text-muted-foreground"
              options={[
                { value: 'all', label: 'All memories' },
                ...collections.map((item) => ({ value: item.id, label: item.name })),
              ]}
            />
          ) : null
        }
      />
    </div>
  );
}

function Composer({
  busy,
  onAsk,
  onStop,
  scope,
}: {
  busy: boolean;
  onAsk: (question: string) => void;
  onStop: () => void;
  scope: ReactNode;
}) {
  const [text, setText] = useState('');
  const submit = () => {
    if (text.trim() && !busy) {
      onAsk(text.trim());
      setText('');
    }
  };
  return (
    <form
      className="sticky bottom-0 -mx-1 bg-background px-1 pt-1 pb-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="rounded-2xl border bg-surface p-2 shadow-card focus-within:border-ring">
        <Textarea
          aria-label="Ask a question"
          rows={1}
          maxLength={2000}
          value={text}
          placeholder="Ask about something you saved"
          className="field-sizing-content max-h-48 min-h-10 resize-none border-0 bg-transparent px-2 text-[15px] outline-none"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center justify-between">
          {scope ?? <span />}
          {busy ? (
            <Button size="icon" variant="outline" aria-label="Stop answering" onClick={onStop}>
              <Square className="fill-current" />
            </Button>
          ) : (
            <Button size="icon" type="submit" aria-label="Send" disabled={!text.trim()}>
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
const Question = ({ children }: { children: string }) => (
  <div className="flex justify-end">
    <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 break-words whitespace-pre-wrap text-accent-foreground">
      <span className="sr-only">You asked: </span>
      {children}
    </p>
  </div>
);

const placeOf = (citation: CitationDto) => (citation.page ? `Page ${citation.page}` : citation.heading);

export function Answer({
  content,
  citations,
  status = 'complete',
  streaming = false,
}: {
  content: string;
  citations: CitationDto[];
  status?: MessageDto['status'];
  streaming?: boolean;
}) {
  const { answer, suggestion } = splitAnswer(content);
  const byLabel = new Map(citations.map((citation) => [citation.label, citation]));
  // Sources are numbered in the order they are first cited, which reads better than raw labels.
  const order: string[] = [];
  for (const [, label] of answer.matchAll(/\[(S\d+)\]/g))
    if (label && byLabel.has(label) && !order.includes(label)) order.push(label);
  const linked = answer.replace(/ ?\[(S\d+)\]/g, (_, label: string) =>
    byLabel.has(label) ? `[${order.indexOf(label) + 1}](#cite-${label})` : '',
  );
  const used = order.map((label) => byLabel.get(label)!);
  const renderLink = (href: string, children: ReactNode) => {
    const citation = href.startsWith('#cite-') ? byLabel.get(href.slice(6)) : undefined;
    if (!citation) return undefined;
    return (
      <Link
        href={`/app/memories/${citation.memoryId}`}
        title={[citation.title, placeOf(citation), citation.quote].filter(Boolean).join('\n')}
        aria-label={`Source ${String(children)}: ${citation.title}`}
        className="mr-0.5 ml-1 inline-block rounded bg-accent px-1.5 text-xs font-medium text-accent-foreground no-underline hover:underline"
      >
        {children}
      </Link>
    );
  };
  return (
    <div aria-busy={streaming}>
      {linked && <Markdown renderLink={renderLink}>{linked}</Markdown>}
      {status !== 'complete' && (
        <p className="mt-2 text-sm text-muted-foreground">
          {status === 'stopped' ? 'You stopped this answer.' : 'This answer was not completed.'}
        </p>
      )}
      {suggestion && (
        <div className="mt-4 rounded-xl border border-dashed p-4">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            AI suggestion, not from your memories
          </p>
          <Markdown className="text-sm">{suggestion}</Markdown>
        </div>
      )}
      {!streaming && used.length > 0 && (
        <section className="mt-5 border-t pt-3" aria-label="Sources">
          <ol className="space-y-0.5">
            {used.map((citation, index) => (
              <li key={citation.label}>
                <Link
                  href={`/app/memories/${citation.memoryId}`}
                  className="flex gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted"
                >
                  <span className="mt-0.5 h-fit rounded bg-accent px-1.5 text-xs font-medium text-accent-foreground">
                    {index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="font-medium">{citation.title}</span>
                    {placeOf(citation) && (
                      <span className="text-muted-foreground">, {placeOf(citation)}</span>
                    )}
                    {citation.quote && (
                      <span className="mt-0.5 line-clamp-2 text-muted-foreground">{citation.quote}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
