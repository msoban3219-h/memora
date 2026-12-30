import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import type { AskEvent } from '@memora/shared';
import { api, parseEvents, refreshSession } from '@/lib/api';
import { formatBytes, safeHref, timeAgo } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { data, failure, server, signIn, url, user } from './server';

describe('api client', () => {
  it('renews an expired token once for parallel requests, then repeats them', async () => {
    signIn();
    let refreshes = 0;
    server.use(
      http.get(url('/dashboard'), ({ request }) =>
        request.headers.get('Authorization') === 'Bearer fresh'
          ? data('ok')
          : failure(401, 'TOKEN_EXPIRED', 'Expired'),
      ),
      http.post(url('/auth/refresh'), () => {
        refreshes++;
        return data({ accessToken: 'fresh', user });
      }),
    );
    expect(await Promise.all([api.get('/dashboard'), api.get('/dashboard')])).toEqual(['ok', 'ok']);
    expect(refreshes).toBe(1);
  });
  it('signs out when the session has ended', async () => {
    signIn();
    server.use(
      http.get(url('/dashboard'), () => failure(401, 'X', 'No')),
      http.post(url('/auth/refresh'), () => failure(401, 'X', 'No')),
    );
    await expect(api.get('/dashboard')).rejects.toMatchObject({ status: 401 });
    expect(useAuth.getState().status).toBe('out');
  });
  it('does not treat an outage while opening the page as signed out', async () => {
    useAuth.setState({ status: 'loading' });
    server.use(http.post(url('/auth/refresh'), () => failure(502, 'X', 'Down')));
    await refreshSession();
    expect(useAuth.getState().status).toBe('offline');
    server.use(http.post(url('/auth/refresh'), () => data({ accessToken: 'fresh', user })));
    await refreshSession();
    expect(useAuth.getState().status).toBe('in');
  });
  it('stays signed in when the refresh fails for another reason', async () => {
    signIn();
    server.use(
      http.get(url('/dashboard'), () => failure(401, 'X', 'No')),
      http.post(url('/auth/refresh'), () => failure(503, 'X', 'Down')),
    );
    await expect(api.get('/dashboard')).rejects.toMatchObject({ status: 401 });
    expect(useAuth.getState().status).toBe('in');
  });
});

it('reads events that are split at any byte, including inside a character', async () => {
  const events: AskEvent[] = [
    { type: 'delta', text: 'Zürich ' },
    { type: 'delta', text: '日本\n\nend' },
  ] as AskEvent[];
  const bytes = new TextEncoder().encode(
    `: open\n\n${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}`,
  );
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const received = [];
  for await (const event of parseEvents(stream)) received.push(event);
  expect(received).toEqual(events);
});

it('formats values and refuses unsafe links', () => {
  expect(formatBytes(500)).toBe('500 B');
  expect(formatBytes(1536)).toBe('1.5 KB');
  expect(formatBytes(20 * 1024 * 1024)).toBe('20 MB');
  const now = Date.parse('2026-01-10T12:00:00Z');
  expect(timeAgo('2026-01-10T11:59:40Z', now)).toBe('just now');
  expect(timeAgo('2026-01-10T09:00:00Z', now)).toBe('3 hours ago');
  expect(timeAgo('2026-01-09T09:00:00Z', now)).toBe('yesterday');
  expect(safeHref('javascript:alert(1)')).toBeUndefined();
  expect(safeHref('https://example.com')).toBe('https://example.com');
});
