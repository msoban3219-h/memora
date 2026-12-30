import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { FileUp, Hash, Keyboard, Link2, MessagesSquare, NotebookPen, Search } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { SuggestionDto } from '@memora/shared';
import { Dialog, Kbd } from '@/components/ui';
import { useDebounced } from '@/hooks/use-debounced';
import { GO_KEYS } from '@/hooks/use-shortcuts';
import { api } from '@/lib/api';
import { useUi } from '@/stores/ui';

const item =
  'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground';
const group =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground';

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useUi();
  return (
    <DialogPrimitive.Root open={paletteOpen} onOpenChange={setPaletteOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border bg-raised shadow-pop"
        >
          <DialogPrimitive.Title className="sr-only">Search and commands</DialogPrimitive.Title>
          <Palette close={() => setPaletteOpen(false)} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Palette({ close }: { close: () => void }) {
  const [text, setText] = useState('');
  const query = useDebounced(text.trim());
  const navigate = useNavigate();
  const { openAdd, setShortcutsOpen } = useUi();
  const { data: suggestions = [] } = useQuery({
    queryKey: ['memories', 'suggestions', query],
    queryFn: ({ signal }) => api.get<SuggestionDto[]>('/search/suggestions', { q: query }, signal),
    enabled: query.length > 1,
  });
  const run = (action: () => void) => () => {
    close();
    action();
  };
  const typed = text.trim();
  const matches = (label: string) => !typed || label.toLowerCase().includes(typed.toLowerCase());
  const actions = [
    { label: 'Write a note', icon: NotebookPen, run: () => openAdd('note') },
    { label: 'Upload files', icon: FileUp, run: () => openAdd('file') },
    { label: 'Save a link', icon: Link2, run: () => openAdd('link') },
    { label: 'Keyboard shortcuts', icon: Keyboard, run: () => setShortcutsOpen(true) },
  ].filter((action) => matches(action.label));
  const pages = Object.values(GO_KEYS).filter((page) => matches(page.label));
  return (
    // The server decides which memories match, so cmdk's own filter is off.
    <Command shouldFilter={false} label="Search and commands">
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 text-muted-foreground" aria-hidden />
        <Command.Input
          autoFocus
          value={text}
          onValueChange={setText}
          placeholder="Search or type a command"
          className="h-13 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
      </div>
      <Command.List className="max-h-[55vh] overflow-y-auto p-2">
        {typed && (
          <Command.Group className={group}>
            <Command.Item
              value="search"
              className={item}
              onSelect={run(() => void navigate(`/app/search?q=${encodeURIComponent(typed)}`))}
            >
              <Search />
              <span className="truncate">Search for “{typed}”</span>
            </Command.Item>
            <Command.Item
              value="ask"
              className={item}
              onSelect={run(() => void navigate('/app/assistant', { state: { question: typed } }))}
            >
              <MessagesSquare />
              <span className="truncate">Ask the assistant “{typed}”</span>
            </Command.Item>
          </Command.Group>
        )}
        {typed && suggestions.length > 0 && (
          <Command.Group heading="Memories and tags" className={group}>
            {suggestions.map((suggestion) => (
              <Command.Item
                key={`${suggestion.kind}-${suggestion.id ?? suggestion.label}`}
                value={`${suggestion.kind}-${suggestion.id ?? suggestion.label}`}
                className={item}
                onSelect={run(
                  () =>
                    void navigate(
                      suggestion.id
                        ? `/app/memories/${suggestion.id}`
                        : `/app/memories?tag=${encodeURIComponent(suggestion.label)}`,
                    ),
                )}
              >
                {suggestion.kind === 'tag' ? <Hash /> : <NotebookPen />}
                <span className="truncate">{suggestion.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {actions.length > 0 && (
          <Command.Group heading="Actions" className={group}>
            {actions.map((action) => (
              <Command.Item
                key={action.label}
                value={action.label}
                className={item}
                onSelect={run(action.run)}
              >
                <action.icon />
                {action.label}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {pages.length > 0 && (
          <Command.Group heading="Go to" className={group}>
            {pages.map((page) => (
              <Command.Item
                key={page.to}
                value={page.to}
                className={item}
                onSelect={run(() => void navigate(page.to))}
              >
                {page.label}
              </Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command>
  );
}

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useUi();
  const rows: [string, string[]][] = [
    ['Search and commands', ['Ctrl K']],
    ['Write a note', ['N']],
    ['Upload files', ['U']],
    ...Object.entries(GO_KEYS).map(([key, page]): [string, string[]] => [
      `Go to ${page.label}`,
      ['G', key.toUpperCase()],
    ]),
    ['Show this list', ['?']],
  ];
  return (
    <Dialog
      open={shortcutsOpen}
      onOpenChange={setShortcutsOpen}
      title="Keyboard shortcuts"
      className="max-w-sm"
    >
      <dl className="space-y-2.5">
        {rows.map(([label, keys]) => (
          <div key={label} className="flex justify-between text-sm">
            <dt>{label}</dt>
            <dd className="flex gap-1">
              {keys.map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
