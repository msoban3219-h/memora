import type { ApiErrorBody, AskEvent, AuthDto } from '@memora/shared';
import { useAuth } from '@/stores/auth';

const BASE = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`;
export const googleSignInUrl = `${BASE}/auth/google`;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong';

interface Options {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
}

let refreshing: Promise<boolean> | null = null;

/** Someone who is already signed in stays signed in. Only a page that is still opening shows the notice. */
const markOffline = () =>
  useAuth.setState((state) => (state.status === 'loading' ? { status: 'offline' } : state));

/** Renews the access token from the HttpOnly cookie. Parallel callers share one request. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const response = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (!response.ok) {
        // Only a clear "no" ends the session. A server hiccup should not sign people out.
        if (response.status === 401 || response.status === 403) useAuth.getState().signOut();
        else markOffline();
        return false;
      }
      const { data } = (await response.json()) as { data: AuthDto };
      useAuth.getState().signIn(data.accessToken, data.user);
      return true;
    } catch {
      markOffline();
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function send(
  path: string,
  { method = 'GET', body, query, signal }: Options,
  retry = true,
): Promise<Response> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {}))
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  const token = useAuth.getState().accessToken;
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}${params.size ? `?${params.toString()}` : ''}`, {
      method,
      signal,
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', 'Could not reach Memora. Check your connection and try again.');
  }
  if (response.status === 401 && token && retry && !path.startsWith('/auth/') && (await refreshSession()))
    return send(path, { method, body, query, signal }, false);
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      problem?.error.code ?? 'UNKNOWN',
      problem?.error.message ?? 'Something went wrong. Please try again.',
      problem?.error.details,
    );
  }
  return response;
}

export interface PageOf<T> {
  items: T[];
  nextCursor: string | null;
}
export const api = {
  async request<T>(path: string, options: Options = {}): Promise<T> {
    const response = await send(path, options);
    if (response.status === 204) return undefined as T;
    return ((await response.json()) as { data: T }).data;
  },
  get: <T>(path: string, query?: Options['query'], signal?: AbortSignal) =>
    api.request<T>(path, { query, signal }),
  post: <T = void>(path: string, body: unknown = {}) => api.request<T>(path, { method: 'POST', body }),
  put: <T = void>(path: string, body: unknown) => api.request<T>(path, { method: 'PUT', body }),
  patch: <T = void>(path: string, body: unknown = {}) => api.request<T>(path, { method: 'PATCH', body }),
  delete: <T = void>(path: string, body?: unknown) => api.request<T>(path, { method: 'DELETE', body }),
  async page<T>(path: string, query?: Options['query'], signal?: AbortSignal): Promise<PageOf<T>> {
    const response = await send(path, { query, signal });
    const { data, meta } = (await response.json()) as { data: T[]; meta: { nextCursor: string | null } };
    return { items: data, nextCursor: meta.nextCursor };
  },
  async download(path: string, query: Options['query'], fallbackName: string): Promise<void> {
    const response = await send(path, { query });
    const name =
      /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
    const url = URL.createObjectURL(await response.blob());
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  /** Reads a server-sent event stream. EventSource cannot send a body or an Authorization header. */
  async *ask(conversationId: string, question: string, signal: AbortSignal): AsyncGenerator<AskEvent> {
    const response = await send(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: { question },
      signal,
    });
    if (!response.body) return;
    yield* parseEvents(response.body);
  },
};

export async function* parseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (line.startsWith('data: ')) yield JSON.parse(line.slice(6)) as AskEvent;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}
