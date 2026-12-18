import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type OrbitTheme = 'dark' | 'light';

const THEME_STORAGE_KEY = 'orbitdesk_theme_v1';

interface ThemeContextValue {
  theme: OrbitTheme;
  toggleTheme: () => void;
  setTheme: (next: OrbitTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function loadInitialTheme(): OrbitTheme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      return stored;
    }
  } catch {
    // Ignore storage access errors in sandboxed/test contexts.
  }
  return 'dark';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<OrbitTheme>(() => loadInitialTheme());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors.
    }
  }, [theme]);

  const setTheme = (next: OrbitTheme) => setThemeState(next);
  const toggleTheme = () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
