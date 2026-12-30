'use client';

import { Activity, MessagesSquare, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ActivityDto } from '@memora/shared';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { useActivity } from '@/lib/queries';
import { formatDate } from '@/lib/utils';

const KINDS = {
  memory_added: { icon: Plus, text: 'Saved' },
  memory_edited: { icon: Pencil, text: 'Edited' },
  conversation: { icon: MessagesSquare, text: 'Asked in' },
} as const;

export function ActivityPage() {
  const { data, isPending, error, refetch } = useActivity();
  const days = new Map<string, ActivityDto[]>();
  for (const item of data ?? []) {
    const day = formatDate(item.at);
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return (
    <>
      <PageHeader title="Recent activity" />
      {isPending ? (
        <Skeleton className="h-72" />
      ) : error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState icon={Activity} title="No activity yet">
          What you save, edit and ask will be listed here.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {[...days].map(([day, items]) => (
            <section key={day}>
              <h2 className="mb-2 text-sm font-medium text-muted-foreground">
                {day === formatDate(new Date().toISOString()) ? 'Today' : day}
              </h2>
              <Card className="divide-y">
                {items.map((item) => {
                  const { icon: Icon, text } = KINDS[item.kind];
                  return (
                    <Link
                      key={item.id}
                      href={item.link}
                      className="flex items-center gap-3 px-4 py-3 text-sm first:rounded-t-xl last:rounded-b-xl hover:bg-muted"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="text-muted-foreground">{text}</span> {item.title}
                      </span>
                      <time className="text-xs text-muted-foreground" dateTime={item.at}>
                        {new Date(item.at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })}
                      </time>
                    </Link>
                  );
                })}
              </Card>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
