import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type OrbitTheme = 'liquid-glass' | 'graphite' | 'paper';

const THEME_STORAGE_KEY = 'orbitdesk_theme_v2';

export const THEME_OPTIONS: Array<{ id: OrbitTheme; label: string }> = [
  { id: 'liquid-glass', label: 'Liquid Glass' },
  { id: 'graphite', label: 'Graphite' },
  { id: 'paper', label: 'Paper' },
];

interface ThemeContextValue {
  theme: OrbitTheme;
  setTheme: (next: OrbitTheme) => void;
  cycleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function loadInitialTheme(): OrbitTheme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'liquid-glass' || stored === 'graphite' || stored === 'paper') {
      return stored;
    }
  } catch {
    // Ignore storage access errors in sandboxed/test contexts.
  }
  return 'liquid-glass';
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
  const cycleTheme = () =>
    setThemeState((prev) =>
      prev === 'liquid-glass' ? 'graphite' : prev === 'graphite' ? 'paper' : 'liquid-glass',
    );

  return (
    <ThemeContext.Provider value={{ theme, setTheme, cycleTheme }}>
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
