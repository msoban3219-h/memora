'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useRouter, useParams } from '@/lib/navigation';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { toast } from 'sonner';
import { changePasswordSchema, updateProfileSchema, type UserDto } from '@memora/shared';
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { TwoFactorSettings } from '@/components/two-factor';
import { Avatar, useSetTheme } from '@/layouts/app-layout';
import { ApiError, api, messageOf } from '@/lib/api';
import { useModels, useRefreshMemories, useSessions, useTags, useUsage } from '@/lib/queries';
import { formatBytes, formatNumber, plural, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { useUi, type Theme } from '@/stores/ui';
import { showErrors } from './auth';

const TABS = [
  ['profile', 'Profile'],
  ['security', 'Security'],
  ['ai', 'AI and privacy'],
  ['usage', 'Usage'],
  ['data', 'Your data'],
] as const;

export function SettingsPage() {
  const { tab } = useParams<{ tab?: string }>();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  if (!user) return null;
  const active = TABS.some(([key]) => key === tab) ? tab : 'profile';
  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" />
      <Tabs value={active} onValueChange={(value) => router.push(`/app/settings/${value}`)}>
        <div className="-mx-4 mb-6 overflow-x-auto px-4">
          <TabsList>
            {TABS.map(([key, label]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="profile" className="space-y-5">
          <Profile user={user} />
        </TabsContent>
        <TabsContent value="security" className="space-y-5">
          <Password user={user} />
          <Section
            title="Two-factor authentication"
            description="Asks for a code from your phone when you sign in, so a stolen password is not enough."
          >
            <TwoFactorSettings user={user} />
          </Section>
          <Sessions />
        </TabsContent>
        <TabsContent value="ai" className="space-y-5">
          <AiSettings user={user} />
        </TabsContent>
        <TabsContent value="usage" className="space-y-5">
          <Usage />
        </TabsContent>
        <TabsContent value="data" className="space-y-5">
          <Tags />
          <Export />
          <DeleteAccount user={user} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
const Section = ({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) => (
  <Card className="p-5 sm:p-6">
    <h2 className="font-semibold">{title}</h2>
    {description && <p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p>}
    <div className="mt-5">{children}</div>
  </Card>
);

function useSaveUser(success?: string) {
  const setUser = useAuth((state) => state.setUser);
  return useMutation({
    mutationFn: (work: () => Promise<UserDto>) => work(),
    onSuccess: (user) => {
      setUser(user);
      if (success) toast.success(success);
    },
  });
}

function Profile({ user }: { user: UserDto }) {
  const save = useSaveUser('Profile saved');
  const picture = useSaveUser('Picture updated');
  const file = useRef<HTMLInputElement>(null);
  const theme = useUi((state) => state.theme);
  const setTheme = useSetTheme();
  const form = useForm({ resolver: zodResolver(updateProfileSchema), values: { name: user.name } });
  return (
    <>
      <Section title="Profile">
        <div className="mb-6 flex flex-wrap items-center gap-4">
          <Avatar className="size-16 text-xl" />
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="Choose a profile picture"
            tabIndex={-1}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = '';
              if (!chosen) return;
              if (chosen.size > 2 * 1024 * 1024) {
                toast.error('Pictures can be up to 2 MB');
                return;
              }
              const body = new FormData();
              body.append('avatar', chosen);
              picture.mutate(() => api.put('/users/me/avatar', body));
            }}
          />
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={picture.isPending}
              onClick={() => file.current?.click()}
            >
              Change picture
            </Button>
            {user.avatarUrl && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => picture.mutate(() => api.delete('/users/me/avatar'))}
              >
                Remove
              </Button>
            )}
          </div>
        </div>
        <form
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((values) => save.mutate(() => api.patch('/users/me', values)))}
        >
          <Field label="Name" error={form.formState.errors.name?.message}>
            {(props) => <Input {...props} autoComplete="name" {...form.register('name')} />}
          </Field>
          <Field label="Email">{(props) => <Input {...props} value={user.email} disabled />}</Field>
          <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
            Save
          </Button>
        </form>
      </Section>
      <Section title="Appearance">
        <div className="flex items-center justify-between gap-4 text-sm">
          <span>Theme</span>
          <Select
            label="Theme"
            value={theme}
            onValueChange={(value) => setTheme(value as Theme)}
            options={[
              { value: 'system', label: 'Match device' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>
      </Section>
    </>
  );
}

function Password({ user }: { user: UserDto }) {
  const client = useQueryClient();
  const form = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const { errors } = form.formState;
  const setUser = useAuth((state) => state.setUser);
  const change = useMutation({
    mutationFn: (values: { currentPassword?: string; newPassword: string }) =>
      api.post('/users/me/password', values),
    onSuccess: () => {
      form.reset();
      setUser({ ...user, hasPassword: true });
      toast.success('Password changed. Other devices were signed out.');
      return client.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (error) => showErrors(error, form.setError),
  });
  return (
    <Section
      title={user.hasPassword ? 'Change password' : 'Set a password'}
      description="Other devices will be signed out."
    >
      <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => change.mutate(values))}>
        {user.hasPassword && (
          <Field label="Current password" error={errors.currentPassword?.message}>
            {(props) => (
              <Input
                {...props}
                type="password"
                autoComplete="current-password"
                {...form.register('currentPassword')}
              />
            )}
          </Field>
        )}
        <Field
          label="New password"
          error={errors.newPassword?.message ?? errors.root?.message}
          hint="At least 10 characters."
        >
          {(props) => (
            <Input {...props} type="password" autoComplete="new-password" {...form.register('newPassword')} />
          )}
        </Field>
        <Button type="submit" loading={change.isPending}>
          {user.hasPassword ? 'Change password' : 'Set password'}
        </Button>
      </form>
    </Section>
  );
}
function describeAgent(agent: string): string {
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Firefox\//.test(agent)
      ? 'Firefox'
      : /Chrome\//.test(agent)
        ? 'Chrome'
        : /Safari\//.test(agent)
          ? 'Safari'
          : 'Unknown browser';
  const system = /Android/.test(agent)
    ? 'Android'
    : /iPhone|iPad/.test(agent)
      ? 'iOS'
      : /Windows/.test(agent)
        ? 'Windows'
        : /Mac OS/.test(agent)
          ? 'macOS'
          : /Linux/.test(agent)
            ? 'Linux'
            : '';
  return system ? `${browser} on ${system}` : browser;
}
function Sessions() {
  const { data, isPending, error, refetch } = useSessions();
  const client = useQueryClient();
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/users/me/sessions/${id}`),
    onSuccess: () => {
      toast.success('Signed out');
      return client.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
  return (
    <Section
      title="Where you are signed in"
      description="A device you sign out can keep working for up to 15 minutes."
    >
      {isPending ? (
        <Skeleton className="h-16" />
      ) : error ? (
        <ErrorState error={error} retry={() => void refetch()} />
      ) : (
        <ul className="divide-y">
          {data.map((session) => (
            <li
              key={session.id}
              className="flex items-center justify-between gap-4 py-3 text-sm first:pt-0 last:pb-0"
            >
              <span>
                <span className="block font-medium">{describeAgent(session.userAgent)}</span>
                <span className="text-muted-foreground">Active {timeAgo(session.lastUsedAt)}</span>
              </span>
              {session.current ? (
                <span className="text-primary">This device</span>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  loading={revoke.isPending && revoke.variables === session.id}
                  onClick={() => revoke.mutate(session.id)}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function AiSettings({ user }: { user: UserDto }) {
  const { data: models } = useModels();
  const refresh = useRefreshMemories();
  const setUser = useAuth((state) => state.setUser);
  const [turningOff, setTurningOff] = useState(false);
  const consent = useMutation({
    mutationFn: (granted: boolean) => api.put<UserDto>('/users/me/ai-consent', { granted }),
    onSuccess: (next) => {
      setUser(next);
      setTurningOff(false);
      toast.success(
        next.aiConsent
          ? 'AI is on. Your memories are being prepared.'
          : 'AI is off and its data was deleted.',
      );
      return refresh();
    },
  });
  const model = useSaveUser('Model changed');
  return (
    <>
      <Section
        title="AI processing"
        description="Memora uses Google Gemini to search by meaning, answer questions, read scanned pages and images, and suggest tags and summaries."
      >
        {models && !models.available && (
          <p className="mb-5 rounded-lg bg-muted px-3 py-2 text-sm">
            AI is not set up on this server yet. You can turn it on now, and it will start working once a
            Gemini key is added.
          </p>
        )}
        <label className="flex items-center justify-between gap-6">
          <span className="text-sm font-medium">Allow AI processing of my memories</span>
          <Switch
            checked={user.aiConsent}
            disabled={consent.isPending}
            onCheckedChange={(granted) => (granted ? consent.mutate(true) : setTurningOff(true))}
          />
        </label>
        <ul className="mt-5 list-disc space-y-1.5 border-t pt-5 pl-5 text-sm text-muted-foreground">
          <li>When this is on, the text of your memories is sent to Google to be processed.</li>
          <li>When it is off, nothing is sent. Notes, files and keyword search keep working.</li>
          <li>
            Turning it off deletes embeddings, suggestions and insights. Saved conversations stay until you
            delete them.
          </li>
        </ul>
      </Section>
      {models && (
        <Section title="Answer model" description="Used for the assistant and weekly insights.">
          <Select
            label="Answer model"
            value={user.preferences.aiModel ?? models.defaultModel}
            onValueChange={(aiModel) => model.mutate(() => api.patch('/users/me/preferences', { aiModel }))}
            options={models.models.map((name) => ({
              value: name,
              label: name === models.defaultModel ? `${name} (default)` : name,
            }))}
          />
        </Section>
      )}
      <ConfirmDialog
        open={turningOff}
        onOpenChange={setTurningOff}
        title="Turn off AI processing?"
        description="Embeddings, suggestions and insights will be deleted. Your memories stay. Turning AI on again processes everything from the start."
        action="Turn off"
        loading={consent.isPending}
        onConfirm={() => consent.mutate(false)}
      />
    </>
  );
}

const OPERATIONS: Record<string, string> = {
  chat: 'Assistant answers',
  planning: 'Understanding questions',
  embedding: 'Search by meaning',
  ocr: 'Reading images',
  suggestions: 'Suggestions',
  insights: 'Insights',
};
function Usage() {
  const { data, isPending, error, refetch } = useUsage();
  if (isPending) return <Skeleton className="h-80" />;
  if (error) return <ErrorState error={error} retry={() => void refetch()} />;
  const { storage, today } = data;
  const daily = data.daily.map((row) => ({ day: row.day, tokens: row.inputTokens + row.outputTokens }));
  const total = daily.reduce((sum, row) => sum + row.tokens, 0);
  return (
    <>
      <Section title="Storage">
        <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          {[
            ['Files', formatNumber(storage.files)],
            ['File size', formatBytes(storage.fileBytes)],
            ['Saved characters', formatNumber(storage.textChars)],
            ['Searchable passages', formatNumber(storage.chunks)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section
        title="AI tokens"
        description="Embedding tokens are estimated, because the service does not report them."
      >
        {today.limit > 0 && (
          <div className="mb-6">
            <div className="flex justify-between text-sm">
              <span>Today</span>
              <span className="tabular-nums">
                {formatNumber(today.tokens)} of {formatNumber(today.limit)}
              </span>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-label="AI tokens used today"
              aria-valuemin={0}
              aria-valuemax={today.limit}
              aria-valuenow={Math.min(today.tokens, today.limit)}
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.min(100, (today.tokens / today.limit) * 100)}%` }}
              />
            </div>
          </div>
        )}
        {total === 0 ? (
          <p className="text-sm text-muted-foreground">No AI usage in the last 30 days.</p>
        ) : (
          <>
            <div className="h-44" role="img" aria-label={`${formatNumber(total)} tokens in the last 30 days`}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={daily} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={60}
                    tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
                    tickFormatter={(day: string) => day.slice(5)}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--raised)',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      fontSize: 13,
                    }}
                    itemStyle={{ color: 'var(--foreground)' }}
                    formatter={(value) => [formatNumber(Number(value)), 'Tokens']}
                  />
                  <Area
                    dataKey="tokens"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    fill="var(--primary)"
                    fillOpacity={0.14}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <table className="mt-5 w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-normal">Last 30 days</th>
                  <th className="pb-2 text-right font-normal">Requests</th>
                  <th className="pb-2 text-right font-normal">Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.byOperation.map((row) => (
                  <tr key={row.operation}>
                    <td className="py-2">{OPERATIONS[row.operation] ?? row.operation}</td>
                    <td className="py-2 text-right tabular-nums">{formatNumber(row.requests)}</td>
                    <td className="py-2 text-right tabular-nums">{formatNumber(row.tokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Section>
    </>
  );
}

function Tags() {
  const { data } = useTags();
  const refresh = useRefreshMemories();
  const [editing, setEditing] = useState<{ id: string; name: string; count: number } | null>(null);
  const done = () => {
    setEditing(null);
    return refresh();
  };
  const rename = useMutation({
    mutationFn: (name: string) => api.patch(`/tags/${editing!.id}`, { name }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: () => api.delete(`/tags/${editing!.id}`), onSuccess: done });
  return (
    <Section
      title="Tags"
      description="Select a tag to rename or delete it. Renaming to an existing tag merges the two."
    >
      {data?.length ? (
        <div className="flex flex-wrap gap-2">
          {data.map((tag) => (
            <Button key={tag.id} variant="outline" size="sm" onClick={() => setEditing(tag)}>
              {tag.name}
              <span className="text-muted-foreground tabular-nums">{tag.count}</span>
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">You have no tags yet.</p>
      )}
      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title="Edit tag"
        description={editing ? `Used by ${plural(editing.count, 'memory', 'memories')}.` : undefined}
        className="max-w-sm"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get('name')).trim();
            if (name) rename.mutate(name);
          }}
        >
          <Input name="name" aria-label="Tag name" defaultValue={editing?.name} maxLength={40} required />
          <div className="flex justify-between">
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              Delete tag
            </Button>
            <Button type="submit" loading={rename.isPending}>
              Rename
            </Button>
          </div>
        </form>
      </Dialog>
    </Section>
  );
}
function Export() {
  const run = useMutation({
    mutationFn: (format: 'markdown' | 'json') =>
      api.download('/memories/export', { format }, format === 'json' ? 'memora.json' : 'memora.md'),
  });
  return (
    <Section
      title="Export"
      description="Download the text and details of all your memories. Original files are not included; open a memory to download its file."
    >
      <div className="flex flex-wrap gap-2">
        {(['markdown', 'json'] as const).map((format) => (
          <Button
            key={format}
            variant="outline"
            loading={run.isPending && run.variables === format}
            onClick={() => run.mutate(format)}
          >
            {format === 'json' ? 'Export JSON' : 'Export Markdown'}
          </Button>
        ))}
      </div>
    </Section>
  );
}
function DeleteAccount({ user }: { user: UserDto }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const remove = useMutation({
    mutationFn: () => api.delete('/users/me', { password: password || undefined, confirm }),
    onSuccess: () => {
      useAuth.getState().signOut();
      toast.success('Your account was deleted');
    },
    onError: () => undefined,
  });
  return (
    <Section
      title="Delete account"
      description="Deletes your account, memories, files and conversations. This cannot be undone."
    >
      <Button variant="danger" onClick={() => setOpen(true)}>
        Delete account
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Delete your account?"
        description="Everything you saved will be deleted. Export your data first if you want to keep it."
        className="max-w-md"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            remove.mutate();
          }}
        >
          {user.hasPassword && (
            <Field
              label="Password"
              error={
                remove.error
                  ? remove.error instanceof ApiError && remove.error.code === 'WRONG_PASSWORD'
                    ? 'That password is incorrect'
                    : messageOf(remove.error)
                  : undefined
              }
            >
              {(props) => (
                <Input
                  {...props}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              )}
            </Field>
          )}
          <Field label="Type DELETE to confirm">
            {(props) => (
              <Input
                {...props}
                autoComplete="off"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={confirm !== 'DELETE' || (user.hasPassword && !password)}
              loading={remove.isPending}
            >
              Delete everything
            </Button>
          </div>
        </form>
      </Dialog>
    </Section>
  );
}
