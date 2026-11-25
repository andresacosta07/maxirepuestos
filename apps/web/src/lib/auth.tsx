import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LoginInput, SessionUser, SetupInput } from '@maxi/shared';
import { api, ApiError, UNAUTHORIZED_EVENT } from './api';

type AuthState =
  | { status: 'loading' }
  | { status: 'offline' }
  | { status: 'anonymous'; needsSetup: boolean; notice?: string }
  | { status: 'authenticated'; user: SessionUser };

interface AuthContextValue {
  state: AuthState;
  login: (input: LoginInput) => Promise<void>;
  /** Creates the first administrator (only while the system has no users). */
  setup: (input: SetupInput) => Promise<void>;
  logout: () => Promise<void>;
  /** Asks the server again who is signed in (the "retry" button when there was no connection). */
  reload: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Knows who is signed in. Everything else in the app is shown only to a signed-in person. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const queryClient = useQueryClient();

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const { user } = await api.get<{ user: SessionUser }>('/auth/me');
      setState({ status: 'authenticated', user });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        try {
          const { needsSetup } = await api.get<{ needsSetup: boolean }>('/auth/status');
          setState({ status: 'anonymous', needsSetup });
        } catch {
          setState({ status: 'offline' });
        }
      } else {
        setState({ status: 'offline' });
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A screen that was working got "sign in" from the API: the session ended.
  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.clear();
      setState((current) =>
        current.status === 'authenticated' ? { status: 'anonymous', needsSetup: false, notice: 'Tu sesión terminó. Inicia sesión de nuevo.' } : current,
      );
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(() => {
    const enter = async (path: string, body: unknown) => {
      const { user } = await api.postJson<{ user: SessionUser }>(path, body);
      queryClient.clear(); // nothing from a previous person may stay on screen
      setState({ status: 'authenticated', user });
    };
    return {
      state,
      login: (input) => enter('/auth/login', input),
      setup: (input) => enter('/auth/setup', input),
      logout: async () => {
        try {
          await api.postJson('/auth/logout', {});
        } finally {
          queryClient.clear();
          setState({ status: 'anonymous', needsSetup: false });
        }
      },
      reload: () => void load(),
    };
  }, [state, queryClient, load]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return value;
}

/** The signed-in person (only call this on screens that are shown after signing in). */
export function useUser(): SessionUser {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('No hay una sesión iniciada');
  return state.user;
}
