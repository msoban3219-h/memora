import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import type { MemoryListItemDto, UserDto } from '@memora/shared';
import { createQueryClient } from '@/lib/queries';
import { useAuth } from '@/stores/auth';

export const url = (path: string) => `*/api/v1${path}`;
export const data = (value: unknown, status = 200) => HttpResponse.json({ data: value }, { status });
export const page = (items: unknown[]) => HttpResponse.json({ data: items, meta: { nextCursor: null } });
export const failure = (
  status: number,
  code: string,
  message: string,
  details?: { path: string; message: string }[],
) => HttpResponse.json({ error: { code, message, details, requestId: 'r' } }, { status });

export const server = setupServer(
  http.get(url('/config'), () => data({ googleSignIn: false, aiAvailable: true })),
  http.get(url('/tags'), () => data([])),
  http.get(url('/collections'), () => data([])),
);

export const user: UserDto = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  avatarUrl: null,
  hasPassword: true,
  twoFactorEnabled: false,
  aiConsent: true,
  preferences: { theme: 'system', aiModel: null },
  createdAt: '2026-01-01T00:00:00.000Z',
} as UserDto;
export const memory = {
  id: 'm1',
  type: 'note',
  title: 'React hooks',
  description: '',
  excerpt: 'Rules of hooks',
  category: '',
  tags: ['react'],
  collectionIds: [],
  isFavorite: false,
  isArchived: false,
  status: 'completed',
  processingError: null,
  semanticReady: true,
  sourceUrl: null,
  siteName: null,
  deletedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as unknown as MemoryListItemDto;

export const signIn = (changes: Partial<UserDto> = {}) =>
  useAuth.setState({ accessToken: 'token', user: { ...user, ...changes }, status: 'in' });

export function renderPage(
  element: ReactElement,
  { path = '/', at = path }: { path?: string; at?: string } = {},
) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path={path} element={element} />
          <Route path="*" element={<p>Other page</p>} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
}
