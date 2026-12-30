import { memo, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn, safeHref } from '@/lib/utils';

/**
 * Renders saved or generated Markdown. Raw HTML is not rendered, and images become links: a remote image
 * would load by itself and could send private text to another server inside its address.
 */
export const Markdown = memo(function Markdown({
  children,
  className,
  renderLink,
}: {
  children: string;
  className?: string;
  renderLink?: (href: string, children: ReactNode) => ReactNode | undefined;
}) {
  return (
    <div className={cn('prose prose-memora max-w-none text-[15px] leading-relaxed', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children: label }) =>
            renderLink?.(href ?? '', label) ?? (
              <a href={safeHref(href)} target="_blank" rel="noopener noreferrer nofollow">
                {label}
              </a>
            ),
          img: ({ src, alt }) => (
            <a
              href={safeHref(typeof src === 'string' ? src : undefined)}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {alt || 'Image link'}
            </a>
          ),
          table: ({ children: rows }) => (
            <div className="overflow-x-auto">
              <table>{rows}</table>
            </div>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
