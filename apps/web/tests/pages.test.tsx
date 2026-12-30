import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { CitationDto } from '@memora/shared';
import { AddDialog } from '@/components/memory/add-dialog';
import { MemoryCard } from '@/components/memory/memory-card';
import { Markdown } from '@/components/markdown';
import { ApiError, api } from '@/lib/api';
import { useShortcuts } from '@/hooks/use-shortcuts';
import { Answer, AssistantPage } from '@/screens/assistant';
import { LoginPage, RegisterPage } from '@/screens/auth';
import { MemoriesPage } from '@/screens/memories';
import { SettingsPage } from '@/screens/settings';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { data, failure, memory, page, renderPage, server, signIn, url, user } from './server';

const citation = (label: string, title: string, extra: Partial<CitationDto> = {}) =>
  ({ label, memoryId: `id-${label}`, title, page: null, heading: null, quote: '', ...extra }) as CitationDto;

describe('sign in', () => {
  it('checks the form before sending and shows a refusal', async () => {
    server.use(
      http.post(url('/auth/login'), () =>
        failure(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect'),
      ),
    );
    renderPage(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email or password is incorrect')).toBeVisible();
    expect(useAuth.getState().status).toBe('out');
  });
  it('asks for the second step, and starts over when it expires', async () => {
    let expired = false;
    server.use(
      http.post(url('/auth/login'), () => data({ twoFactorChallenge: 'challenge' })),
      http.post(url('/auth/two-factor'), async ({ request }) => {
        if (expired) return failure(401, 'CHALLENGE_EXPIRED', 'This took too long. Please sign in again.');
        expect(await request.json()).toEqual({ challenge: 'challenge', code: '123456' });
        expired = true;
        return failure(422, 'WRONG_CODE', 'No', [{ path: 'code', message: 'That code is not correct.' }]);
      }),
    );
    renderPage(<LoginPage />);
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'right password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await userEvent.type(await screen.findByLabelText('Authentication code'), '123456');
    expect(useAuth.getState().status).toBe('out');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('That code is not correct.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/This took too long/)).toBeVisible();
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });
  it('registers and keeps the token out of storage', async () => {
    server.use(http.post(url('/auth/register'), () => data({ accessToken: 'secret-token', user }, 201)));
    renderPage(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(useAuth.getState().status).toBe('in'));
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret-token');
  });
  it('shows a server message next to its field', async () => {
    server.use(
      http.post(url('/auth/register'), () =>
        failure(409, 'EMAIL_TAKEN', 'Taken', [
          { path: 'email', message: 'This email already has an account' },
        ]),
      ),
    );
    renderPage(<RegisterPage />);
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse battery');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('This email already has an account'),
    );
  });
});

describe('memories', () => {
  it('sends filters from the address and offers to clear them when nothing matches', async () => {
    signIn();
    const queries: string[] = [];
    server.use(
      http.get(url('/memories'), ({ request }) => {
        queries.push(new URL(request.url).search);
        return page([]);
      }),
    );
    renderPage(<MemoriesPage />, { path: '/app/memories', at: '/app/memories?tag=react&type=pdf' });
    await userEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Nothing saved yet')).toBeVisible();
    expect(queries[0]).toContain('tag=react');
    expect(queries[0]).toContain('type=pdf');
    expect(queries.at(-1)).not.toContain('tag');
  });
  it('shows an error with a way to retry', async () => {
    signIn();
    let calls = 0;
    server.use(
      http.get(url('/memories'), () =>
        ++calls === 1 ? failure(422, 'X', 'That did not work') : page([memory]),
      ),
    );
    renderPage(<MemoriesPage />);
    expect(await screen.findByText('That did not work')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'React hooks' })).toHaveAttribute(
      'href',
      '/app/memories/m1',
    );
  });
  it('puts the star back when the server refuses', async () => {
    signIn();
    server.use(
      http.get(url('/memories'), () => page([memory])),
      http.put(url('/memories/m1/favorite'), () => failure(500, 'X', 'Could not save')),
    );
    renderPage(<MemoriesPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add to favorites' }));
    expect(await screen.findByText('Could not save')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Add to favorites' })).toBeVisible();
  });
  it('shows processing states', () => {
    renderPage(
      <>
        <MemoryCard memory={{ ...memory, status: 'extracting_text' }} />
        <MemoryCard memory={{ ...memory, id: 'm2', status: 'failed' }} />
      </>,
    );
    expect(screen.getByText('Extracting text')).toBeVisible();
    expect(screen.getByText('Needs attention')).toBeVisible();
  });
});

describe('adding', () => {
  it('validates and saves a note with tags', async () => {
    signIn();
    let body: unknown;
    server.use(
      http.post(url('/memories'), async ({ request }) => {
        body = await request.json();
        return data(memory, 201);
      }),
    );
    useUi.getState().openAdd('note');
    renderPage(<AddDialog />);
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Enter a title')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Title'), 'Hooks');
    await userEvent.type(screen.getByRole('textbox', { name: 'Note' }), 'Call them at the top level');
    await userEvent.type(screen.getByLabelText('Tags'), 'React{Enter}hooks,');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() =>
      expect(body).toMatchObject({
        type: 'note',
        title: 'Hooks',
        content: 'Call them at the top level',
        tags: ['react', 'hooks'],
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('uploads several files and reports each result', async () => {
    signIn();
    // jsdom and Node disagree about FormData, so the call is replaced here. Real uploads are tested in the API suite.
    const uploads = [
      () => Promise.resolve(memory),
      () => Promise.reject(new ApiError(415, 'X', 'This file is damaged')),
    ];
    const real = api.request;
    const request = vi
      .spyOn(api, 'request')
      .mockImplementation((path, options) =>
        path === '/memories/upload' ? (uploads.shift()!() as never) : real(path, options),
      );
    useUi.getState().openAdd('file');
    renderPage(<AddDialog />);
    await userEvent.upload(screen.getByLabelText('Choose files'), [
      new File(['a'], 'a.txt', { type: 'text/plain' }),
      new File(['b'], 'b.pdf', { type: 'application/pdf' }),
    ]);
    expect(await screen.findByText('This file is damaged')).toBeVisible();
    expect(screen.getByLabelText('Uploaded')).toBeVisible();
    expect(uploads).toHaveLength(0);
    request.mockRestore();
  });
});

describe('two-factor settings', () => {
  it('goes from password to QR code to recovery codes', async () => {
    signIn();
    server.use(
      http.get(url('/users/me/sessions'), () => data([])),
      http.post(url('/users/me/two-factor/setup'), () =>
        data({ secret: 'ABCDEFGH', uri: 'otpauth://totp/Memora:a?secret=ABCDEFGH' }),
      ),
      http.post(url('/users/me/two-factor/enable'), () => data({ recoveryCodes: ['AAAAA-BBBBB'] })),
    );
    renderPage(<SettingsPage />, { path: '/app/settings/:tab', at: '/app/settings/security' });
    await userEvent.click(screen.getByRole('button', { name: 'Set up' }));
    await userEvent.type(screen.getByLabelText('Password'), 'my password');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('ABCD EFGH')).toBeVisible();
    await userEvent.type(screen.getByLabelText('6-digit code from the app'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('AAAAA-BBBBB')).toBeVisible();
    expect(useAuth.getState().user?.twoFactorEnabled).toBe(true);
  });
});

describe('assistant', () => {
  it('says when the server has no AI key, instead of asking for consent', async () => {
    signIn({ aiConsent: false });
    server.use(http.get(url('/config'), () => data({ googleSignIn: false, aiAvailable: false })));
    renderPage(<AssistantPage />);
    expect(await screen.findByText('The assistant is not set up yet')).toBeVisible();
    expect(screen.queryByText('Review AI settings')).not.toBeInTheDocument();
  });
  it('asks for consent first', () => {
    signIn({ aiConsent: false });
    renderPage(<AssistantPage />);
    expect(screen.getByText('The assistant is turned off')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
  it('numbers cited sources and separates suggestions', () => {
    renderPage(
      <Answer
        content={'Trees [S3]. Clusters [S1][S3].\n\n[[SUGGESTION]]\nTry a forest.'}
        citations={[citation('S1', 'Notes'), citation('S3', 'Lecture', { page: 12 })]}
      />,
    );
    expect(screen.getAllByRole('link', { name: 'Source 1: Lecture' })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Source 2: Notes' })).toHaveAttribute(
      'href',
      '/app/memories/id-S1',
    );
    const sources = within(screen.getByRole('region', { name: 'Sources' })).getAllByRole('listitem');
    expect(sources[0]).toHaveTextContent('Lecture, Page 12');
    expect(screen.getByText('AI suggestion, not from your memories')).toBeVisible();
    expect(screen.queryByText(/\[\[SUGGESTION/)).not.toBeInTheDocument();
  });
  it('streams an answer, and offers a retry when it fails', async () => {
    signIn();
    let calls = 0;
    const saved: unknown[] = [];
    const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
    server.use(
      http.get(url('/conversations'), () => page([])),
      http.get(url('/conversations/c1/messages'), () => page(saved)),
      http.post(url('/conversations/c1/messages'), () => {
        if (++calls === 1)
          return new HttpResponse(event({ type: 'error', code: 'AI', message: 'The AI service is busy' }), {
            headers: { 'Content-Type': 'text/event-stream' },
          });
        saved.push(
          { id: '1', role: 'user', content: 'Hello?', citations: [], status: 'complete' },
          {
            id: '2',
            role: 'assistant',
            content: 'Found it [S1].',
            citations: [citation('S1', 'My note')],
            status: 'complete',
          },
        );
        return new HttpResponse(
          event({ type: 'sources', citations: [citation('S1', 'My note')] }) +
            event({ type: 'delta', text: 'Found it [S1].' }) +
            event({ type: 'done', message: saved[1] }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      }),
    );
    renderPage(<AssistantPage />, { path: '/app/assistant/:id', at: '/app/assistant/c1' });
    await userEvent.type(await screen.findByLabelText('Ask a question'), 'Hello?{Enter}');
    expect(await screen.findByText('The AI service is busy')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Found it', { exact: false })).toBeVisible();
    expect(await screen.findByRole('region', { name: 'Sources' })).toHaveTextContent('My note');
  });
});

it('does not run saved HTML, unsafe links or remote images', () => {
  const { container } = renderPage(
    <Markdown>
      {'<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![pixel](https://evil.test/p.png)'}
    </Markdown>,
  );
  expect(container.querySelector('script, img')).toBeNull();
  expect(container.innerHTML).not.toContain('javascript:');
});

it('asks before turning AI off', async () => {
  signIn();
  let sent: unknown;
  server.use(
    http.get(url('/ai/models'), () => data({ available: true, models: ['m'], defaultModel: 'm' })),
    http.put(url('/users/me/ai-consent'), async ({ request }) => {
      sent = await request.json();
      return data({ ...user, aiConsent: false });
    }),
  );
  renderPage(<SettingsPage />, { path: '/app/settings/:tab', at: '/app/settings/ai' });
  await userEvent.click(await screen.findByRole('switch'));
  expect(sent).toBeUndefined();
  await userEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Turn off' }),
  );
  await waitFor(() => expect(useAuth.getState().user?.aiConsent).toBe(false));
  expect(sent).toEqual({ granted: false });
});

it('ignores single-key shortcuts while typing', () => {
  const Probe = () => {
    useShortcuts();
    return <input aria-label="Box" />;
  };
  renderPage(<Probe />);
  fireEvent.keyDown(screen.getByLabelText('Box'), { key: 'n' });
  expect(useUi.getState().add.open).toBe(false);
  fireEvent.keyDown(document.body, { key: 'n' });
  expect(useUi.getState().add.open).toBe(true);
  useUi.getState().closeAdd();
  fireEvent.keyDown(screen.getByLabelText('Box'), { key: 'k', ctrlKey: true });
  expect(useUi.getState().paletteOpen).toBe(true);
  useUi.getState().setPaletteOpen(false);
});
