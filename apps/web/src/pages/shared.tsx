import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Link2Off } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import type { PublicShareDto } from '@memora/shared';
import { Logo } from '@/components/logo';
import { Markdown } from '@/components/markdown';
import { Badge, Button, EmptyState, ErrorState, Spinner } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { formatDate, safeHref } from '@/lib/utils';

export function SharedPage() {
  const { token = '' } = useParams();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['public-share', token],
    queryFn: () => api.get<PublicShareDto>(`/public/shares/${encodeURIComponent(token)}`),
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    const meta = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' });
    document.head.append(meta);
    return () => meta.remove();
  }, []);
  const source = safeHref(data?.sourceUrl);
  const file = safeHref(data?.fileUrl);
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <header className="mb-10">
        <Link to="/" className="rounded-lg">
          <Logo />
        </Link>
      </header>
      <main>
        {isPending ? (
          <Spinner />
        ) : error ? (
          error instanceof ApiError && (error.status === 404 || error.status === 422) ? (
            <EmptyState icon={Link2Off} title="This link no longer works">
              It may have expired, or the owner turned it off.
            </EmptyState>
          ) : (
            <ErrorState error={error} retry={() => void refetch()} />
          )
        ) : (
          <article>
            <h1 className="text-3xl leading-tight font-semibold break-words">{data.title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Shared memory, updated {formatDate(data.updatedAt)}
            </p>
            {data.description && (
              <p className="mt-4 text-lg text-pretty text-muted-foreground">{data.description}</p>
            )}
            {(source || file) && (
              <div className="mt-5 flex flex-wrap gap-2">
                {file && (
                  <Button variant="outline" asChild>
                    <a href={file} target="_blank" rel="noopener noreferrer">
                      <Download />
                      Open file
                    </a>
                  </Button>
                )}
                {source && (
                  <Button variant="outline" asChild>
                    <a href={source} target="_blank" rel="noopener noreferrer nofollow">
                      <ExternalLink />
                      Open web page
                    </a>
                  </Button>
                )}
              </div>
            )}
            <div className="mt-8">
              {data.type === 'note' ? (
                <Markdown>{data.content}</Markdown>
              ) : (
                <div className="leading-relaxed break-words whitespace-pre-wrap">{data.content}</div>
              )}
            </div>
            {data.tags.length > 0 && (
              <div className="mt-8 flex flex-wrap gap-1.5">
                {data.tags.map((tag) => (
                  <Badge key={tag}>{tag}</Badge>
                ))}
              </div>
            )}
          </article>
        )}
      </main>
    </div>
  );
}
