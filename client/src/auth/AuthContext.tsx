/**
 * Holds the signed-in user for the whole app. The user comes from
 * GET /api/auth/me; nothing about roles is trusted from the browser,
 * the server checks every request again.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { RegisterInput, SessionUser } from '@bbms/shared';
import { api, ApiError, SESSION_EXPIRED_EVENT, setCsrfToken } from '../api/client';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<SessionUser>;
  /** Creates the account; the server signs the new user in straight away. */
  register: (input: RegisterInput) => Promise<SessionUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const ME_KEY = ['auth', 'me'];

async function fetchMe(): Promise<SessionUser | null> {
  try {
    return (await api.get<{ user: SessionUser }>('/auth/me')).user;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 60_000, retry: false });

  const startSession = useCallback(
    (res: { user: SessionUser; csrfToken: string }) => {
      setCsrfToken(res.csrfToken);
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, res.user);
      return res.user;
    },
    [queryClient],
  );

  const login = useCallback(
    async (identifier: string, password: string) =>
      startSession(await api.post<{ user: SessionUser; csrfToken: string }>('/auth/login', { identifier, password })),
    [startSession],
  );

  const register = useCallback(
    async (input: RegisterInput) => startSession(await api.post<{ user: SessionUser; csrfToken: string }>('/auth/register', input)),
    [startSession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setCsrfToken(null);
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
      void navigate('/login', { replace: true });
    }
  }, [navigate, queryClient]);

  // When any request reports an expired session, drop the user and go to sign-in.
  useEffect(() => {
    const onExpired = () => {
      setCsrfToken(null);
      queryClient.setQueryData(ME_KEY, null);
      void navigate('/login?expired=1', { replace: true });
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [navigate, queryClient]);

  const value = useMemo(() => ({ user: data ?? null, loading: isLoading, login, register, logout }), [data, isLoading, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
