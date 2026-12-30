import { createContext, type ComponentChildren } from 'preact';
import { useCallback, useContext, useEffect, useState } from 'preact/hooks';
import type { SessionResponse, SessionUser } from '@arc-team-manager/shared';
import { apiFetch } from './api';

interface SessionContextValue {
  loading: boolean;
  session: SessionResponse | null;
  user: SessionUser | null;
  discordApiMode: 'mock' | 'live';
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue>({
  loading: true,
  session: null,
  user: null,
  discordApiMode: 'mock',
  refresh: async () => undefined,
  logout: async () => undefined,
});

export function SessionProvider({ children }: { children: ComponentChildren }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<SessionResponse | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<SessionResponse>('/api/auth/session');
      setSession(data);
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  }, []);

  return (
    <SessionContext.Provider
      value={{
        loading,
        session,
        user: session?.user ?? null,
        discordApiMode: session?.discordApiMode ?? 'mock',
        refresh,
        logout,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  return useContext(SessionContext);
}
