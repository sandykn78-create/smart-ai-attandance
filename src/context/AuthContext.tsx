import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';

export type UserRole = 'ADMIN' | 'TEACHER' | 'STUDENT';

export interface AuthUserProfile {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  status: string;
  profilePhotoUrl: string;
  teacherId?: number;
  studentId?: number;
  usn?: string;
  employeeCode?: string;
  designation?: string;
  phone?: string;
  canCaptureAttendance?: boolean;
  canEditStudents?: boolean;
  canApproveCorrections?: boolean;
}

export interface AppNotification {
  id: number;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

export interface AiServiceStatus {
  connected: boolean;
  url: string | null;
  details: string;
}

interface AuthContextValue {
  token: string | null;
  user: AuthUserProfile | null;
  loading: boolean;
  notifications: AppNotification[];
  unreadCount: number;
  aiService: AiServiceStatus | null;
  login: (email: string, password: string) => Promise<void>;
  setupInitialAdmin: (fullName: string, email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Token kept strictly in React memory (never persisted to localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [aiService, setAiService] = useState<AiServiceStatus | null>(null);

  const apiFetchWithToken = useCallback(
    async <T = unknown>(
      authToken: string | null,
      url: string,
      options: RequestInit = {}
    ): Promise<T> => {
      const headers = new Headers(options.headers || {});
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      let resp: Response;
      try {
        resp = await fetch(url, { ...options, headers });
      } catch (err) {
        // Wake sleeping container/proxy socket and retry once on transient network TypeError
        await fetch('/api/health').catch(() => {});
        await new Promise((r) => setTimeout(r, 700));
        try {
          resp = await fetch(url, { ...options, headers });
        } catch {
          const msg = err instanceof Error ? err.message : '';
          if (msg.toLowerCase().includes('failed to fetch') || err instanceof TypeError) {
            throw new Error(
              'Connection to the server was interrupted while uploading or processing your request. Please retry in a moment.'
            );
          }
          throw err;
        }
      }

      const contentType = resp.headers.get('content-type') || '';
      const rawText = await resp.text();
      let payload: Record<string, unknown> | null = null;
      const trimmed = rawText.trim();
      if (
        trimmed.length > 0 &&
        (contentType.includes('application/json') ||
          trimmed.startsWith('{') ||
          trimmed.startsWith('['))
      ) {
        try {
          const parsed: unknown = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') {
            payload = parsed as Record<string, unknown>;
          }
        } catch {
          payload = null;
        }
      }

      if (!resp.ok) {
        throw new Error(
          (payload && typeof payload.error === 'string' && payload.error) ||
            `Request failed (${resp.status})`
        );
      }
      if (resp.status !== 204 && payload === null) {
        throw new Error(
          'Server returned an unexpected or empty response. Please refresh and try again.'
        );
      }
      return payload as T;
    },
    []
  );

  const apiFetch = useCallback(
    async <T = unknown>(url: string, options: RequestInit = {}): Promise<T> => {
      return apiFetchWithToken<T>(token, url, options);
    },
    [apiFetchWithToken, token]
  );

  const loadSessionDetails = useCallback(
    async (activeToken: string) => {
      const me = await apiFetchWithToken<{
        user: AuthUserProfile;
        unreadNotifications: number;
        aiService: AiServiceStatus;
      }>(activeToken, '/api/auth/me');
      setUser(me.user);
      setUnreadCount(me.unreadNotifications);
      setAiService(me.aiService);

      const notifRes = await apiFetchWithToken<{
        notifications: AppNotification[];
        unreadCount: number;
      }>(activeToken, '/api/notifications');
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
    },
    [apiFetchWithToken]
  );

  useEffect(() => {
    const checkHealth = () => {
      fetch('/api/health')
        .then((r) => r.json())
        .then((d) => {
          if (d?.aiService) setAiService(d.aiService);
        })
        .catch(() => {});
    };
    checkHealth();
    // Keep dev server connection warm while portal tab is open
    const interval = window.setInterval(checkHealth, 3 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      setLoading(true);
      try {
        const res = await apiFetchWithToken<{ token: string }>(
          null,
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          }
        );
        setToken(res.token);
        await loadSessionDetails(res.token);
      } finally {
        setLoading(false);
      }
    },
    [apiFetchWithToken, loadSessionDetails]
  );

  const setupInitialAdmin = useCallback(
    async (fullName: string, email: string, password: string) => {
      setLoading(true);
      try {
        const res = await apiFetchWithToken<{ token: string }>(
          null,
          '/api/auth/setup-admin',
          {
            method: 'POST',
            body: JSON.stringify({ fullName, email, password }),
          }
        );
        setToken(res.token);
        await loadSessionDetails(res.token);
      } finally {
        setLoading(false);
      }
    },
    [apiFetchWithToken, loadSessionDetails]
  );

  const loginWithGoogle = useCallback(async () => {
    setLoading(true);
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();
      const res = await apiFetchWithToken<{ token: string }>(
        null,
        '/api/auth/firebase-login',
        {
          method: 'POST',
          body: JSON.stringify({ idToken }),
        }
      );
      setToken(res.token);
      await loadSessionDetails(res.token);
    } finally {
      setLoading(false);
    }
  }, [apiFetchWithToken, loadSessionDetails]);

  const logout = useCallback(async () => {
    setToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadCount(0);
    try {
      await signOut(auth);
    } catch {
      // Ignore if not Firebase signed-in
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    await loadSessionDetails(token);
  }, [token, loadSessionDetails]);

  const refreshNotifications = useCallback(async () => {
    if (!token) return;
    const res = await apiFetchWithToken<{
      notifications: AppNotification[];
      unreadCount: number;
    }>(token, '/api/notifications');
    setNotifications(res.notifications);
    setUnreadCount(res.unreadCount);
  }, [apiFetchWithToken, token]);

  const markNotificationRead = useCallback(
    async (id: number) => {
      if (!token) return;
      await apiFetchWithToken(token, `/api/notifications/${id}/read`, {
        method: 'PATCH',
      });
      await refreshNotifications();
    },
    [apiFetchWithToken, refreshNotifications, token]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!token) return;
    await apiFetchWithToken(token, '/api/notifications/read-all', {
      method: 'POST',
    });
    await refreshNotifications();
  }, [apiFetchWithToken, refreshNotifications, token]);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        loading,
        notifications,
        unreadCount,
        aiService,
        login,
        setupInitialAdmin,
        loginWithGoogle,
        logout,
        refreshProfile,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
