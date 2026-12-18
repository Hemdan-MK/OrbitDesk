import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { logoutUser, type AuthSession } from '../lib/api';

const STORAGE_KEY = 'orbitdesk_session_v1';

interface AuthContextValue {
  apiBaseUrl: string;
  session: AuthSession | null;
  setSession: (next: AuthSession | null) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredSession(): AuthSession | null {
  try {
    const localRaw = window.localStorage.getItem(STORAGE_KEY);
    if (localRaw) {
      return JSON.parse(localRaw) as AuthSession;
    }
    const legacyRaw = window.sessionStorage.getItem(STORAGE_KEY);
    if (legacyRaw) {
      window.localStorage.setItem(STORAGE_KEY, legacyRaw);
      window.sessionStorage.removeItem(STORAGE_KEY);
      return JSON.parse(legacyRaw) as AuthSession;
    }
    return null;
  } catch {
    return null;
  }
}

export function AuthProvider({
  apiBaseUrl,
  children,
}: {
  apiBaseUrl: string;
  children: ReactNode;
}) {
  const [session, setSessionState] = useState<AuthSession | null>(() => loadStoredSession());

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY) return;
      if (!event.newValue) {
        setSessionState(null);
        return;
      }
      try {
        setSessionState(JSON.parse(event.newValue) as AuthSession);
      } catch {
        setSessionState(null);
      }
    }

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setSession = (next: AuthSession | null) => {
    setSessionState(next);
    try {
      if (next) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  };

  const signOut = async () => {
    if (session) {
      await logoutUser(apiBaseUrl, session.token).catch(() => {});
    }
    setSession(null);
  };

  return (
    <AuthContext.Provider value={{ apiBaseUrl, session, setSession, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
