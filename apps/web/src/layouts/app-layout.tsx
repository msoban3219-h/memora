'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Archive,
  Bell,
  FolderClosed,
  LayoutDashboard,
  Library,
  LogOut,
  Menu as MenuIcon,
  MessagesSquare,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Trash2,
  UploadCloud,
  type LucideIcon,
} from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { useDropzone } from 'react-dropzone';
import Link from 'next/link';
import { useRouter, usePathname } from '@/lib/navigation';
import { CommandPalette, ShortcutsDialog } from '@/components/command-palette';
import { Logo } from '@/components/logo';
import { Offline } from '@/components/offline';
import { Redirect } from '@/components/redirect';
import { AddDialog } from '@/components/memory/add-dialog';
import {
  Button,
  Kbd,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Spinner,
} from '@/components/ui';
import { useShortcuts } from '@/hooks/use-shortcuts';
import { api } from '@/lib/api';
import { useNotifications } from '@/lib/queries';
import { cn, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useUi, type Theme } from '@/stores/ui';

const NAV: { to: string; label: string; icon: LucideIcon; end?: boolean }[][] = [
  [
    { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/app/memories', label: 'My memories', icon: Library },
    { to: '/app/assistant', label: 'AI assistant', icon: MessagesSquare },
    { to: '/app/collections', label: 'Collections', icon: FolderClosed },
    { to: '/app/favorites', label: 'Favorites', icon: Star },
    { to: '/app/insights', label: 'Insights', icon: Sparkles },
    { to: '/app/activity', label: 'Recent activity', icon: Activity },
  ],
  [
    { to: '/app/archive', label: 'Archive', icon: Archive },
    { to: '/app/trash', label: 'Trash', icon: Trash2 },
    { to: '/app/settings', label: 'Settings', icon: Settings },
  ],
];

export function useLogout() {
  return useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => useAuth.getState().signOut(),
  });
}

export function AppLayout({ children }: { children: ReactNode }) {
  const status = useAuth((state) => state.status);
  const pathname = usePathname();
  if (status === 'loading') return <Spinner label="Opening your memories" />;
  if (status === 'offline') return <Offline />;
  if (status === 'out') return <Redirect to={`/login?next=${encodeURIComponent(pathname)}`} />;
  return <Shell>{children}</Shell>;
}

function Shell({ children }: { children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const pathname = usePathname();
  const openAdd = useUi((state) => state.openAdd);
  useShortcuts();
  useEffect(() => setNavOpen(false), [pathname]);
  const { getRootProps, isDragActive } = useDropzone({
    noClick: true,
    noKeyboard: true,
    onDrop: (files) => files.length && openAdd('file', { files }),
  });
  return (
    <div
      {...getRootProps({ role: undefined, tabIndex: undefined })}
      className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]"
    >
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh border-r bg-surface lg:block">
        <Sidebar />
      </aside>
      <DialogPrimitive.Root open={navOpen} onOpenChange={setNavOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/45 lg:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 w-64 border-r bg-surface data-[state=open]:animate-in data-[state=open]:slide-in-from-left lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <Sidebar />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <div className="flex min-w-0 flex-col">
        <TopBar onMenu={() => setNavOpen(true)} />
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 outline-none sm:px-6 lg:py-8"
        >
          {children}
        </main>
      </div>
      {isDragActive && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-background/90">
          <p className="flex items-center gap-3 text-lg font-medium">
            <UploadCloud className="text-primary" aria-hidden />
            Drop to save in Memora
          </p>
        </div>
      )}
      <AddDialog />
      <CommandPalette />
      <ShortcutsDialog />
    </div>
  );
}

function NavItem({ to, exact, children }: { to: string; exact?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const active = pathname === to || (!exact && pathname.startsWith(`${to}/`));
  return (
    <Link
      href={to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
        active
          ? 'bg-accent font-medium text-accent-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </Link>
  );
}

function Sidebar() {
  const user = useAuth((state) => state.user);
  return (
    <div className="flex h-full flex-col p-3">
      <Link href="/app" className="mb-5 rounded-lg px-2 pt-2">
        <Logo />
      </Link>
      <nav aria-label="Main" className="flex flex-1 flex-col justify-between overflow-y-auto">
        {NAV.map((group, index) => (
          <ul key={index} className="space-y-0.5">
            {group.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavItem to={to} exact={end}>
                  <Icon className="size-4" aria-hidden />
                  {label}
                </NavItem>
              </li>
            ))}
          </ul>
        ))}
      </nav>
      <Link
        href="/app/settings/profile"
        className="mt-3 flex items-center gap-2.5 rounded-lg border-t px-2 pt-3 pb-1 hover:text-primary"
      >
        <Avatar />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{user?.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
        </span>
      </Link>
    </div>
  );
}

export function Avatar({ className }: { className?: string }) {
  const user = useAuth((state) => state.user);
  const [broken, setBroken] = useState<string | null>(null);
  const shared = cn('size-8 shrink-0 rounded-full', className);
  if (user?.avatarUrl && broken !== user.avatarUrl)
    return (
      <img
        src={user.avatarUrl}
        alt=""
        className={cn(shared, 'object-cover')}
        onError={() => setBroken(user.avatarUrl)}
      />
    );
  return (
    <span
      aria-hidden
      className={cn(shared, 'grid place-items-center bg-accent text-sm font-medium text-accent-foreground')}
    >
      {user?.name.charAt(0).toUpperCase()}
    </span>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { openAdd, setPaletteOpen } = useUi();
  const logout = useLogout();
  const router = useRouter();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={onMenu}>
        <MenuIcon />
      </Button>
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-surface px-3 text-sm text-muted-foreground hover:bg-muted sm:max-w-sm"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate text-left">Search your memories</span>
        <span className="hidden sm:inline">
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <div className="ml-auto flex items-center gap-1">
        <Button onClick={() => openAdd()} className="max-sm:size-9 max-sm:px-0" aria-label="Add a memory">
          <Plus />
          <span className="max-sm:hidden">Add</span>
        </Button>
        <Notifications />
        <ThemeMenu />
        <Menu>
          <MenuTrigger className="ml-1 rounded-full" aria-label="Account menu">
            <Avatar />
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => router.push('/app/settings')}>
              <Settings />
              Settings
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => logout.mutate()}>
              <LogOut />
              Sign out
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </header>
  );
}

const THEME_ICONS: Record<Theme, LucideIcon> = { light: Sun, dark: Moon, system: Monitor };
export function useSetTheme() {
  const setTheme = useUi((state) => state.setTheme);
  return (theme: Theme) => {
    setTheme(theme);
    // Remembered for other devices. This device keeps the choice even if saving fails.
    void api.patch('/users/me/preferences', { theme }).catch(() => undefined);
  };
}
function ThemeMenu() {
  const theme = useUi((state) => state.theme);
  const setTheme = useSetTheme();
  const Icon = THEME_ICONS[theme];
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Change theme">
          <Icon />
        </Button>
      </MenuTrigger>
      <MenuContent className="min-w-36">
        {(Object.keys(THEME_ICONS) as Theme[]).map((option) => {
          const OptionIcon = THEME_ICONS[option];
          return (
            <MenuItem
              key={option}
              onSelect={() => setTheme(option)}
              className={cn('capitalize', theme === option && 'font-medium text-primary')}
            >
              <OptionIcon />
              {option}
            </MenuItem>
          );
        })}
      </MenuContent>
    </Menu>
  );
}

function Notifications() {
  const { data } = useNotifications();
  const client = useQueryClient();
  const router = useRouter();
  const refresh = () => client.invalidateQueries({ queryKey: ['notifications'] });
  const read = useMutation({
    mutationFn: (id: string) => api.patch(`/notifications/${id}/read`),
    onSuccess: refresh,
  });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: refresh });
  const unread = data?.unread ?? 0;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger ring-2 ring-background" />
          )}
        </Button>
      </MenuTrigger>
      <MenuContent className="max-h-[70vh] w-80 overflow-y-auto">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-sm font-medium">Notifications</span>
          {unread > 0 && (
            <button
              type="button"
              className="text-xs text-primary hover:underline"
              onClick={() => readAll.mutate()}
            >
              Mark all as read
            </button>
          )}
        </div>
        {data?.items.length ? (
          data.items.map((item) => (
            <MenuItem
              key={item.id}
              className="items-start"
              onSelect={() => {
                if (!item.read) read.mutate(item.id);
                if (item.link) router.push(item.link);
              }}
            >
              <span
                className={cn(
                  'mt-1.5 size-2 shrink-0 rounded-full',
                  item.read
                    ? 'bg-transparent'
                    : item.type === 'processing_failed'
                      ? 'bg-danger'
                      : 'bg-primary',
                )}
              />
              <span className="min-w-0">
                <span className="block">
                  {item.title}
                  {!item.read && <span className="sr-only"> (unread)</span>}
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{item.body}</span>
                <span className="text-xs text-muted-foreground">{timeAgo(item.createdAt)}</span>
              </span>
            </MenuItem>
          ))
        ) : (
          <p className="px-2.5 pt-2 pb-4 text-sm text-muted-foreground">
            Nothing yet. You will hear from us when a file is ready to search.
          </p>
        )}
      </MenuContent>
    </Menu>
  );
}
