import { X } from 'lucide-react';
import { useState } from 'react';
import { useTags } from '@/lib/queries';

export function TagInput({
  value,
  onChange,
  id,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  id?: string;
}) {
  const [draft, setDraft] = useState('');
  const { data: known = [] } = useTags();
  const add = (raw: string) => {
    const next = raw
      .split(',')
      .map((tag) => tag.trim().toLowerCase().slice(0, 40))
      .filter(Boolean);
    if (next.length) onChange([...new Set([...value, ...next])].slice(0, 20));
    setDraft('');
  };
  const listId = `${id ?? 'tags'}-known`;
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border bg-surface px-2 py-1 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
      {value.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-md bg-accent py-0.5 pr-1 pl-2 text-xs text-accent-foreground"
        >
          {tag}
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            className="rounded p-0.5 hover:bg-foreground/10"
            onClick={() => onChange(value.filter((item) => item !== tag))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        list={listId}
        value={draft}
        maxLength={200}
        placeholder={value.length ? '' : 'Type a tag and press Enter'}
        className="h-7 min-w-28 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground/80"
        onChange={(event) =>
          event.target.value.includes(',') ? add(event.target.value) : setDraft(event.target.value)
        }
        onBlur={() => add(draft)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && draft.trim()) {
            event.preventDefault();
            add(draft);
          } else if (event.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
      />
      <datalist id={listId}>
        {known
          .filter((tag) => !value.includes(tag.name))
          .map((tag) => (
            <option key={tag.id} value={tag.name} />
          ))}
      </datalist>
    </div>
  );
}
