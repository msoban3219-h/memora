import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { server } from './server';

vi.mock('next/navigation', () => import('./navigation'));

// Browser features that jsdom does not have.
Object.assign(window, {
  matchMedia: () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }),
  scrollTo: () => undefined,
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
  IntersectionObserver: class {
    unobserve() {}
    observe() {}
    disconnect() {}
  },
});
Object.assign(Element.prototype, {
  scrollIntoView: () => undefined,
  hasPointerCapture: () => false,
  releasePointerCapture: () => undefined,
});

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => {
  useAuth.setState({ accessToken: null, user: null, status: 'out' });
  useUi.setState({ add: { open: false, tab: 'note', files: [] }, paletteOpen: false });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
