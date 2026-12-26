'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  claimAnonymousThreads,
  createBrowserClient,
  ensureAnonymousSession,
  getAuthBaseUrl,
  getOAuthLoginUrl,
  isAnonymousSession,
  isAuthConfigured,
  loadAuthPublicConfig,
  resolveOAuthLoginMode,
  signOut,
} from './client';
import { getOrCreateClientId } from './client-id';
import {
  clearAuthSessionCache,
  getAuthSession,
  getUserInfo,
  type AuthSessionView,
  type UserInfoView,
  type UserMe,
} from './profile';
import { resolveAuthSessionStatus, type AuthSessionStatus } from './session-status';

export type UseSessionOptions = {
  /**
   * @deprecated No longer creates auth.users on page view.
   * Guest auth is created on first chat send via ensureGuestAuth().
   * Kept so existing call sites still compile.
   */
  ensureAnonymous?: boolean;
  /** Skip network bootstrap when the caller already owns client + session. */
  skipBootstrap?: boolean;
};

export type { AuthSessionStatus };

export function useSession(options?: UseSessionOptions) {
  const skipBootstrap = options?.skipBootstrap ?? false;
  const [configured, setConfigured] = useState(isAuthConfigured);
  const [identity, setIdentity] = useState<Session | AuthSessionView | null>(null);
  const session = identity && 'access_token' in identity ? identity : null;
  const fallback = identity && 'authenticated' in identity ? identity : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [clientId] = useState<string | undefined>(() => getOrCreateClientId());
  const client = useMemo(() => (configured ? createBrowserClient() : null), [configured]);

  const retry = useCallback(() => {
    clearAuthSessionCache();
    setError(null);
    setLoading(true);
    setRetryNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    if (skipBootstrap) {
      setLoading(false);
      return;
    }

    let active = true;
    const settle = (value: Session | AuthSessionView | null) => {
      if (!active) return;
      setIdentity(value);
      setError(null);
      setLoading(false);
    };

    if (client) {
      let initial = true;
      // Supabase emits INITIAL_SESSION after reading its own SSR cookies.
      const { data } = client.auth.onAuthStateChange((event, value) => {
        if (!active) return;
        if (event === 'INITIAL_SESSION' && !value) {
          // Older sessions may only have a same-origin BFF cookie.
          void getAuthSession().then(
            (cookie) => {
              if (initial) settle(cookie);
            },
            () => {
              if (initial) settle(null);
            },
          );
          return;
        }
        initial = false;
        clearAuthSessionCache();
        settle(value);
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    }

    void loadAuthPublicConfig()
      .then(async (config) => {
        if (!active) return;
        if (config) setConfigured(true);
        else settle(await getAuthSession());
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setIdentity(null);
        setError(cause instanceof Error ? cause.message : '会话初始化失败');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client, retryNonce, skipBootstrap]);

  const ensureGuestAuth = useCallback(async () => {
    if (!client) return null;
    return ensureAnonymousSession(client);
  }, [client]);

  const cookieAuthenticated = Boolean(fallback?.authenticated);
  const isAnonymous = session
    ? isAnonymousSession(session)
    : Boolean(fallback?.isAnonymous || (fallback?.accessToken && !cookieAuthenticated));
  const hasSession = Boolean(session || cookieAuthenticated || fallback?.accessToken);
  const status = resolveAuthSessionStatus({
    configured: configured || cookieAuthenticated,
    loading,
    hasSession,
    isAnonymous,
    error,
  });

  return {
    session,
    loading,
    client,
    configured: configured || cookieAuthenticated,
    status,
    error,
    retry,
    userId: session?.user?.id ?? fallback?.user?.id ?? null,
    accessToken: session?.access_token ?? fallback?.accessToken ?? null,
    isAnonymous,
    clientId,
    ensureGuestAuth,
  };
}

export function useUser() {
  const { session, loading, configured } = useSession();
  return {
    user: (session?.user ?? null) as User | null,
    loading,
    configured,
  };
}

/**
 * Loads server-side getUserInfo for login-state UI.
 * Falls back to null on 401/network errors so buttons can keep session-based UI.
 */
export function useUserInfo(options?: { baseUrl?: string; ensureAnonymous?: boolean }) {
  const {
    session,
    accessToken,
    userId,
    loading: sessionLoading,
    client,
    configured,
    status,
  } = useSession({
    ensureAnonymous: options?.ensureAnonymous,
  });
  const [userMe, setUserMe] = useState<UserMe | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const baseUrl = options?.baseUrl;

  useEffect(() => {
    if (!accessToken) {
      setUserMe(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setUserMe(null);
    setLoading(true);
    setError(null);

    const load = getUserInfo({
      accessToken: accessToken ?? undefined,
      baseUrl,
    });

    void load
      .then((next) => {
        if (cancelled) return;
        setUserMe(next);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setUserMe(null);
        setError(err instanceof Error && err.message !== 'AUTH_REQUIRED' ? err.message : null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, baseUrl]);

  const userInfo: UserInfoView | null = userMe?.id === userId ? userMe?.userInfo ?? null : null;

  return {
    session,
    client,
    userMe,
    userInfo,
    loading: sessionLoading,
    userInfoLoading: Boolean(session) && loading,
    error,
    configured,
    hasSession: Boolean(session),
    status,
  };
}

/**
 * __CUSTOM__TAG__
 * @purpose 从嵌入页面发起登录和全局退出时交给顶层 Auth，并保留回跳位置。
 * @reason 旧宿主也可能展示子站账号菜单。独立站退出和显式的局部退出继续使用 Supabase。
 */
export function useAuthActions(options?: {
  client?: ReturnType<typeof createBrowserClient> | null;
  /** Prefer the caller's session so anonymous upgrade mode is accurate. */
  session?: Session | null;
  logoutReturnTo?: string;
  onSignedOut?: () => void;
}) {
  const hasCallerSession = options?.client !== undefined && options.session !== undefined;
  const sessionHook = useSession({ skipBootstrap: hasCallerSession });
  const client = options?.client ?? sessionHook.client;
  const session = options?.session ?? sessionHook.session;
  const configured = Boolean(client) || sessionHook.configured;
  const { logoutReturnTo, onSignedOut } = options ?? {};

  const login = useCallback(
    (returnTo?: string) => {
      const mode = resolveOAuthLoginMode(session);
      const href = getOAuthLoginUrl({ returnTo: returnTo ?? window.location.href, mode });
      window.open(href, '_top');
    },
    [session],
  );

  const logout = useCallback(
    async (scope?: 'local' | 'global' | 'others') => {
      if (window.top !== window && (!scope || scope === 'global')) {
        const url = new URL('/logout', getAuthBaseUrl());
        const destination = new URL(logoutReturnTo ?? window.location.href, window.location.origin);
        url.searchParams.set('return_to', destination.href);
        window.open(url.href, '_top');
        return;
      }
      if (!client) return;
      await signOut(client, scope ? { scope } : undefined);
      clearAuthSessionCache();
      if (scope !== 'others') onSignedOut?.();
    },
    [client, logoutReturnTo, onSignedOut],
  );

  return { login, logout, client, configured };
}

export { claimAnonymousThreads, ensureAnonymousSession, getOAuthLoginUrl, isAuthConfigured };
