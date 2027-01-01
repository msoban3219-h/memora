'use client';

import { ArrowRight, Library, Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from '@/lib/navigation';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import type { DashboardDto } from '@memora/shared';
import { MemoryCard, MemoryGrid, MemoryRow } from '@/components/memory/memory-card';
import { Button, Card, EmptyState, ErrorState, Input, Skeleton } from '@/components/ui';
import { useDashboard } from '@/lib/queries';
import { formatNumber, plural } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';

export function DashboardPage() {
  const user = useAuth((state) => state.user);
  const openAdd = useUi((state) => state.openAdd);
  const { data, isPending, error, refetch } = useDashboard();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Hello, {user?.name.split(' ')[0]}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {data
            ? data.totals.memories
              ? `You have ${plural(data.totals.memories, 'memory', 'memories')} saved, ${formatNumber(data.totals.thisWeek)} from the last seven days.`
              : 'Save your first memory to get started.'
            : 'What would you like to find?'}
        </p>
        <QuickSearch />
      </div>
      {isPending ? (
        <DashboardSkeleton />
      ) : error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : data.totals.memories === 0 ? (
        <Card>
          <EmptyState
            icon={Library}
            title="Nothing saved yet"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => openAdd('note')}>Write a note</Button>
                <Button variant="outline" onClick={() => openAdd('file')}>
                  Upload files
                </Button>
                <Button variant="outline" onClick={() => openAdd('link')}>
                  Save a link
                </Button>
              </div>
            }
          >
            Notes, documents, images and links all go in the same place, and you can search across all of
            them.
          </EmptyState>
        </Card>
      ) : (
        <Overview data={data} />
      )}
      {user && !user.aiConsent && data && data.totals.memories > 0 && <AiPrompt />}
    </div>
  );
}

function QuickSearch() {
  const [text, setText] = useState('');
  const router = useRouter();
  return (
    <form
      role="search"
      className="relative mt-5 max-w-2xl"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) router.push(`/app/search?q=${encodeURIComponent(text.trim())}`);
      }}
    >
      <Search
        className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <Input
        aria-label="Search your memories"
        value={text}
        maxLength={500}
        onChange={(event) => setText(event.target.value)}
        placeholder="That document about blockchain security"
        className="h-12 rounded-xl pr-24 pl-11 text-base shadow-card"
      />
      <Button type="submit" className="absolute top-1.5 right-1.5" disabled={!text.trim()}>
        Search
      </Button>
    </form>
  );
}
const AiPrompt = () => (
  <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
    <div className="max-w-xl">
      <h2 className="font-medium">Search by meaning and ask questions</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        These features send your saved text to Google Gemini. They stay off until you turn them on.
      </p>
    </div>
    <Button variant="soft" asChild>
      <Link href="/app/settings/ai">Review AI settings</Link>
    </Button>
  </Card>
);
const Section = ({ title, to, children }: { title: string; to?: string; children: ReactNode }) => (
  <section>
    <div className="mb-3 flex items-center justify-between">
      <h2 className="font-semibold">{title}</h2>
      {to && (
        <Link href={to} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          See all
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )}
    </div>
    {children}
  </section>
);

function Overview({ data }: { data: DashboardDto }) {
  const most = Math.max(1, ...data.categories.map((category) => category.count));
  const saved = data.daily.reduce((sum, day) => sum + day.count, 0);
  return (
    <>
      <Section title="Recently saved" to="/app/memories">
        <MemoryGrid>
          {data.recent.map((memory) => (
            <MemoryCard key={memory.id} memory={memory} />
          ))}
        </MemoryGrid>
      </Section>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">Saved in the last 14 days</h2>
            <span className="text-2xl font-semibold tabular-nums">{formatNumber(saved)}</span>
          </div>
          <div className="mt-4 h-36" role="img" aria-label={`${saved} memories saved in the last 14 days`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.daily} margin={{ top: 4, right: 16, bottom: 0, left: 16 }}>
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  interval={6}
                  tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                  tickFormatter={(day: string) =>
                    new Date(`${day}T00:00:00Z`).toLocaleDateString('en', {
                      day: 'numeric',
                      month: 'short',
                      timeZone: 'UTC',
                    })
                  }
                />
                <Tooltip
                  cursor={{ fill: 'var(--muted)' }}
                  contentStyle={{
                    background: 'var(--raised)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    fontSize: 13,
                  }}
                  labelStyle={{ color: 'var(--muted-foreground)' }}
                  itemStyle={{ color: 'var(--foreground)' }}
                  formatter={(value) => [value, 'Saved']}
                />
                <Bar
                  dataKey="count"
                  fill="var(--primary)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">Categories</h2>
          {data.categories.length ? (
            <ul className="mt-4 space-y-3">
              {data.categories.map((category) => (
                <li key={category.name}>
                  <Link
                    href={`/app/memories?category=${encodeURIComponent(category.name)}`}
                    className="block text-sm hover:text-primary"
                  >
                    <span className="flex justify-between gap-3">
                      <span className="truncate">{category.name}</span>
                      <span className="text-muted-foreground tabular-nums">{category.count}</span>
                    </span>
                    <span className="mt-1.5 block h-1.5 rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${(category.count / most) * 100}%` }}
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              Give a memory a category and it will show up here.
            </p>
          )}
        </Card>
      </div>
      {data.latestInsight && (
        <Card className="p-5">
          <h2 className="font-semibold">Your latest insight</h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed">{data.latestInsight.summary}</p>
          <Link href="/app/insights" className="mt-3 inline-block text-sm text-primary hover:underline">
            Read the full insight
          </Link>
        </Card>
      )}
      {(data.documents.length > 0 || data.frequent.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {data.documents.length > 0 && (
            <Card className="p-3">
              <h2 className="px-2 pt-2 pb-1 font-semibold">Recent documents</h2>
              {data.documents.map((memory) => (
                <MemoryRow key={memory.id} memory={memory} />
              ))}
            </Card>
          )}
          {data.frequent.length > 0 && (
            <Card className="p-3">
              <h2 className="px-2 pt-2 pb-1 font-semibold">Opened most often</h2>
              {data.frequent.map((memory) => (
                <MemoryRow key={memory.id} memory={memory} />
              ))}
            </Card>
          )}
        </div>
      )}
    </>
  );
}
const DashboardSkeleton = () => (
  <div className="space-y-4" role="status" aria-label="Loading">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2].map((key) => (
        <Skeleton key={key} className="h-44" />
      ))}
    </div>
    <Skeleton className="h-52" />
  </div>
);
