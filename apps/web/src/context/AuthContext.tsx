import { createContext, useContext, useState, type ReactNode } from 'react';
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
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthSession;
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

  const setSession = (next: AuthSession | null) => {
    setSessionState(next);
    try {
      if (next) {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } else {
        window.sessionStorage.removeItem(STORAGE_KEY);
      }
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
