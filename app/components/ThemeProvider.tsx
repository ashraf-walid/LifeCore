"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

type Theme = "light" | "dark";

type ThemeContextValue = {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
};

// ─────────────────────────────────────────────
// Context
// ─────────────────────────────────────────────

const ThemeContext = createContext<ThemeContextValue | null>(null);

// ─────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside <ThemeProvider>");
  }
  return ctx;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function getOsTheme(): Theme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function readStoredTheme(): Theme | null {
  try {
    const stored = localStorage.getItem("theme");
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // localStorage unavailable (SSR / private mode)
  }
  return null;
}

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
}

function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // ignore
  }
}

/**
 * Resolve the correct theme on the client at initialisation time.
 * Called once as the useState lazy initialiser — runs only on the client,
 * never during SSR, so window / localStorage are always available here.
 */
function resolveInitialTheme(): Theme {
  return readStoredTheme() ?? getOsTheme();
}

// ─────────────────────────────────────────────
// Provider
// ─────────────────────────────────────────────

export default function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  /**
   * Lazy initialiser runs once on the client.
   * This means `theme` already holds the correct value from the very first
   * render — no setState call inside an effect is needed to "correct" it.
   */
  const [theme, setThemeState] = useState<Theme>(resolveInitialTheme);

  /**
   * Apply the resolved theme to the DOM on first mount.
   * We call only applyTheme (a DOM side-effect), NOT setState, so there is
   * no cascading render.
   */
  useEffect(() => {
    applyTheme(theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally run once — theme is already correct from lazy init

  /**
   * Public API: change theme, sync to DOM and persist.
   */
  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    applyTheme(next);
    saveTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  /**
   * Follow OS preference changes — but only when the user has not set a
   * manual preference (i.e. nothing is stored in localStorage).
   */
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");

    const handleChange = (e: MediaQueryListEvent) => {
      if (!readStoredTheme()) {
        const next: Theme = e.matches ? "dark" : "light";
        setThemeState(next);
        applyTheme(next);
      }
    };

    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
