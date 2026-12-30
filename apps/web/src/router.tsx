import { createBrowserRouter, isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button, Spinner } from './components/ui';
import { AuthLayout } from './layouts/auth-layout';
import { LandingPage } from './pages/landing';

function RouteError() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-semibold">{missing ? 'Page not found' : 'This page stopped working'}</h1>
        <p className="mt-2 text-muted-foreground">
          {missing
            ? 'The address may be wrong, or the page has moved.'
            : 'Reload to try again. Your saved memories are safe.'}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          {!missing && <Button onClick={() => window.location.reload()}>Reload</Button>}
          <Button variant="outline" asChild>
            <Link to="/">Go home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    hydrateFallbackElement: <Spinner />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/s/:token', lazy: async () => ({ Component: (await import('./pages/shared')).SharedPage }) },
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', lazy: async () => ({ Component: (await import('./pages/auth')).LoginPage }) },
          {
            path: '/register',
            lazy: async () => ({ Component: (await import('./pages/auth')).RegisterPage }),
          },
          {
            path: '/forgot-password',
            lazy: async () => ({ Component: (await import('./pages/auth')).ForgotPasswordPage }),
          },
          {
            path: '/reset-password',
            lazy: async () => ({ Component: (await import('./pages/auth')).ResetPasswordPage }),
          },
        ],
      },
      {
        path: '/app',
        lazy: async () => ({ Component: (await import('./layouts/app-layout')).AppLayout }),
        children: [
          {
            index: true,
            lazy: async () => ({ Component: (await import('./pages/dashboard')).DashboardPage }),
          },
          {
            path: 'memories',
            lazy: async () => ({ Component: (await import('./pages/memories')).MemoriesPage }),
          },
          {
            path: 'favorites',
            lazy: async () => ({ Component: (await import('./pages/memories')).FavoritesPage }),
          },
          {
            path: 'archive',
            lazy: async () => ({ Component: (await import('./pages/memories')).ArchivePage }),
          },
          { path: 'trash', lazy: async () => ({ Component: (await import('./pages/memories')).TrashPage }) },
          {
            path: 'memories/:id',
            lazy: async () => ({ Component: (await import('./pages/memory-detail')).MemoryDetailPage }),
          },
          { path: 'search', lazy: async () => ({ Component: (await import('./pages/search')).SearchPage }) },
          {
            path: 'assistant/:id?',
            lazy: async () => ({ Component: (await import('./pages/assistant')).AssistantPage }),
          },
          {
            path: 'collections',
            lazy: async () => ({ Component: (await import('./pages/collections')).CollectionsPage }),
          },
          {
            path: 'collections/:id',
            lazy: async () => ({ Component: (await import('./pages/collections')).CollectionPage }),
          },
          {
            path: 'insights',
            lazy: async () => ({ Component: (await import('./pages/insights')).InsightsPage }),
          },
          {
            path: 'activity',
            lazy: async () => ({ Component: (await import('./pages/activity')).ActivityPage }),
          },
          {
            path: 'settings/:tab?',
            lazy: async () => ({ Component: (await import('./pages/settings')).SettingsPage }),
          },
        ],
      },
    ],
  },
]);
