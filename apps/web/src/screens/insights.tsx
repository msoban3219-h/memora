'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { InsightDto } from '@memora/shared';
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useDuplicates, useInsights } from '@/lib/queries';
import { formatDate, plural } from '@/lib/utils';
import { useAuth } from '@/stores/auth';

export function InsightsPage() {
  const consent = useAuth((state) => state.user?.aiConsent);
  const client = useQueryClient();
  const { data, isPending, error, refetch } = useInsights();
  const generate = useMutation({
    mutationFn: () => api.post('/insights/generate'),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['insights'] }),
        client.invalidateQueries({ queryKey: ['memories', 'dashboard'] }),
      ]),
  });
  return (
    <>
      <PageHeader
        title="Insights"
        actions={
          consent && (
            <Button loading={generate.isPending} onClick={() => generate.mutate()}>
              <Sparkles />
              Write this week’s insight
            </Button>
          )
        }
      >
        A look back at what you have been saving. A new one is written every Monday.
      </PageHeader>
      {isPending ? (
        <Skeleton className="h-60" />
      ) : error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : (
        <div className="space-y-8">
          {data.topics.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Topics title="Topics you save most" items={data.topics} />
              <Topics
                title="On your mind lately"
                items={data.recentSubjects}
                empty="Nothing tagged in the last two weeks."
              />
            </div>
          )}
          {data.reports.length ? (
            data.reports.map((report) => <Report key={report.id} report={report} />)
          ) : consent ? (
            <EmptyState icon={Sparkles} title="No insights yet">
              Save a few memories this week, then come back or write one now.
            </EmptyState>
          ) : (
            <EmptyState
              icon={Sparkles}
              title="Weekly insights need AI processing"
              action={
                <Button variant="outline" asChild>
                  <Link href="/app/settings/ai">Review AI settings</Link>
                </Button>
              }
            >
              Your topics above are counted without AI.
            </EmptyState>
          )}
          <Duplicates />
        </div>
      )}
    </>
  );
}
const Topics = ({
  title,
  items,
  empty,
}: {
  title: string;
  items: { name: string; count: number }[];
  empty?: string;
}) => (
  <Card className="p-5">
    <h2 className="font-semibold">{title}</h2>
    {items.length ? (
      <ul className="mt-3 space-y-2">
        {items.map((item) => (
          <li key={item.name} className="flex justify-between text-sm">
            <Link
              className="truncate hover:text-primary hover:underline"
              href={`/app/memories?tag=${encodeURIComponent(item.name)}`}
            >
              {item.name}
            </Link>
            <span className="text-muted-foreground tabular-nums">{item.count}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
    )}
  </Card>
);
const Report = ({ report }: { report: InsightDto }) => (
  <Card className="p-5 sm:p-6">
    <p className="text-sm text-muted-foreground">
      {formatDate(report.periodStart)} to {formatDate(report.periodEnd)}, from{' '}
      {plural(report.sourceCount, 'memory', 'memories')}
    </p>
    <p className="mt-3 max-w-prose leading-relaxed">{report.summary}</p>
    {report.themes.length > 0 && (
      <>
        <h2 className="mt-5 text-sm font-semibold">Themes</h2>
        <dl className="mt-2 grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {report.themes.map((theme) => (
            <div key={theme.name}>
              <dt className="text-sm font-medium">{theme.name}</dt>
              <dd className="text-sm text-muted-foreground">{theme.detail}</dd>
            </div>
          ))}
        </dl>
      </>
    )}
    {report.suggestions.length > 0 && (
      <>
        <h2 className="mt-5 text-sm font-semibold">Ideas for organising</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {report.suggestions.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </>
    )}
  </Card>
);
function Duplicates() {
  const { data } = useDuplicates();
  if (!data?.length) return null;
  return (
    <section>
      <h2 className="font-semibold">Possible duplicates</h2>
      <p className="mt-1 text-sm text-muted-foreground">Open them to decide which one to keep.</p>
      <Card className="mt-3 divide-y">
        {data.map((group) => (
          <div key={group.memories.map((memory) => memory.id).join()} className="p-4 text-sm">
            <p className="text-xs text-muted-foreground">
              {group.kind === 'exact' ? 'Same content' : 'Very similar'}
            </p>
            <ul className="mt-1.5 space-y-1">
              {group.memories.map((memory) => (
                <li key={memory.id} className="flex justify-between gap-4">
                  <Link
                    className="truncate font-medium hover:text-primary hover:underline"
                    href={`/app/memories/${memory.id}`}
                  >
                    {memory.title}
                  </Link>
                  <span className="shrink-0 text-muted-foreground">{formatDate(memory.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Card>
    </section>
  );
}
