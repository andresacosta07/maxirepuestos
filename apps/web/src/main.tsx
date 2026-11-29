import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/inter';
import '@fontsource-variable/exo-2';
import './theme/theme.css';
import { App } from './App';
import { EnvironmentBanner } from './components/EnvironmentBanner';
import { ToastProvider } from './components/Toast';
import { LoadingScreen, LoginScreen, OfflineScreen, SetupScreen } from './features/auth/AuthScreens';
import { ApiError } from './lib/api';
import { AuthProvider, useAuth } from './lib/auth';
import { listenForNewVersion } from './lib/newVersion';

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el elemento #root');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // The server can restart: keep trying (1 s, 2 s, 4 s…) instead of leaving a screen empty.
      // Only a server that is starting or restarting is worth retrying: a 401/403/404/422 will not fix itself.
      retry: (failures: number, error: Error) => failures < 4 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});

/** Shows the sign-in screens until there is a person signed in; only then the app (and its data requests) exist. */
function AuthGate() {
  const { state } = useAuth();
  if (state.status === 'loading') return <LoadingScreen />;
  if (state.status === 'offline') return <OfflineScreen />;
  if (state.status === 'anonymous') return state.needsSetup ? <SetupScreen /> : <LoginScreen notice={state.notice} />;
  return <App />;
}

// Si la app se actualizó mientras la página estaba abierta, recarga para tomar la versión nueva (lib/newVersion.ts).
listenForNewVersion();

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <EnvironmentBanner />
      <ToastProvider>
        <AuthProvider>
          <AuthGate />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
