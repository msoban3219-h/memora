import { Search as SearchIcon, SearchX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { SearchHitDto } from '@memora/shared';
import { TypeIcon } from '@/components/memory/type-icon';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { useSearch } from '@/lib/queries';
import { cn, plural, timeAgo } from '@/lib/utils';
import { DATE_OPTIONS, TYPE_OPTIONS, daysAgo } from './memories';

const MATCHED = { meaning: 'Similar meaning', keyword: 'Same words', title: 'Title' } as const;

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const mode = params.get('mode') ?? 'hybrid';
  const type = params.get('type');
  const days = params.get('days');
  const category = params.get('category') ?? '';
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const set = (changes: Record<string, string | null>) =>
    setParams((current) => {
      for (const [key, value] of Object.entries(changes)) {
        if (value) current.set(key, value);
        else current.delete(key);
      }
      return current;
    });
  const { data, isPending, isFetching, error, refetch } = useSearch({
    q,
    mode,
    type: type ?? undefined,
    category: category || undefined,
    from: daysAgo(days),
  });
  return (
    <>
      <h1 className="sr-only">Search</h1>
      <form
        role="search"
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          set({ q: text.trim() });
        }}
      >
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          autoFocus
          aria-label="Search your memories"
          value={text}
          maxLength={500}
          onChange={(event) => setText(event.target.value)}
          placeholder="Describe what you remember"
          className="h-12 rounded-xl pr-24 pl-11 text-base shadow-card"
        />
        <Button type="submit" className="absolute top-1.5 right-1.5" disabled={!text.trim()}>
          Search
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Tabs value={mode} onValueChange={(value) => set({ mode: value === 'hybrid' ? null : value })}>
          <TabsList aria-label="Search method">
            <TabsTrigger value="hybrid">Best match</TabsTrigger>
            <TabsTrigger value="semantic">Meaning</TabsTrigger>
            <TabsTrigger value="keyword">Exact words</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select
          label="Type"
          value={type ?? 'all'}
          options={TYPE_OPTIONS}
          onValueChange={(value) => set({ type: value === 'all' ? null : value })}
        />
        <Select
          label="Date"
          value={days ?? 'any'}
          options={DATE_OPTIONS}
          onValueChange={(value) => set({ days: value === 'any' ? null : value })}
        />
        <Input
          aria-label="Category"
          key={category}
          defaultValue={category}
          placeholder="Any category"
          className="w-40"
          onBlur={(event) =>
            event.target.value.trim() !== category && set({ category: event.target.value.trim() })
          }
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
      </div>
      <div className="mt-6" aria-live="polite" aria-busy={isFetching}>
        {!q ? (
          <EmptyState icon={SearchIcon} title="Search everything you saved">
            You do not need the exact words. Describe the topic and Memora looks for the same meaning.
          </EmptyState>
        ) : isPending ? (
          <div className="space-y-3">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-28" />
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} retry={() => void refetch()} />
        ) : (
          <>
            {data.notice && (
              <p className="mb-4 rounded-lg bg-muted px-3 py-2 text-sm">
                {data.notice}
                {data.notice.includes('needs AI') && (
                  <>
                    {' '}
                    <Link to="/app/settings/ai" className="font-medium text-primary hover:underline">
                      AI settings
                    </Link>
                  </>
                )}
              </p>
            )}
            {data.hits.length === 0 ? (
              <EmptyState icon={SearchX} title={`Nothing found for “${q}”`}>
                Try describing it another way, or remove a filter.
              </EmptyState>
            ) : (
              <>
                <p className="mb-3 text-sm text-muted-foreground">{plural(data.hits.length, 'result')}</p>
                <ul className={cn('space-y-3', isFetching && 'opacity-60')}>
                  {data.hits.map((hit) => (
                    <li key={hit.memory.id}>
                      <Hit hit={hit} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
function Hit({ hit: { memory, passage, matchedBy } }: { hit: SearchHitDto }) {
  const place = passage && (passage.page ? `Page ${passage.page}` : passage.heading);
  return (
    <Card className="relative flex gap-4 p-4 focus-within:border-ring hover:border-muted-foreground/40">
      <TypeIcon type={memory.type} />
      <div className="min-w-0 flex-1">
        <h2 className="font-medium">
          <Link
            to={`/app/memories/${memory.id}`}
            className="break-words outline-none after:absolute after:inset-0"
          >
            {memory.title}
          </Link>
        </h2>
        <p className="mt-1 line-clamp-3 text-sm break-words text-muted-foreground">
          {passage?.text ?? memory.excerpt}
        </p>
        <p className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {place && <span className="font-medium text-foreground">{place}</span>}
          <span>{timeAgo(memory.createdAt)}</span>
          {matchedBy.map((match) => (
            <Badge key={match}>{MATCHED[match]}</Badge>
          ))}
        </p>
      </div>
    </Card>
  );
}
