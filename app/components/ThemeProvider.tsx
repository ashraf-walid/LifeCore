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

/** The resolved, applied theme — always concrete. */
export type Theme = "light" | "dark";

/** The user's stored preference — may be 'system' to follow the OS. */
export type ThemePreference = "light" | "dark" | "system";

type ThemeContextValue = {
  /** The currently applied (resolved) theme. Always 'light' or 'dark'. */
  theme: Theme;
  /** The user's stored preference, which may be 'system'. */
  preference: ThemePreference;
  /** Set preference to 'light', 'dark', or 'system'. */
  setPreference: (pref: ThemePreference) => void;
  /** Quick toggle between light and dark (sets a concrete preference). */
  toggleTheme: () => void;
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

function readStoredPreference(): ThemePreference | null {
  try {
    const stored = localStorage.getItem("theme-preference");
    if (stored === "light" || stored === "dark" || stored === "system") {
      return stored;
    }
    // Migrate old 'theme' key written by the previous version
    const legacy = localStorage.getItem("theme");
    if (legacy === "light" || legacy === "dark") {
      localStorage.removeItem("theme");
      savePreference(legacy);
      return legacy;
    }
  } catch {
    // localStorage unavailable (SSR / private mode)
  }
  return null;
}

function savePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem("theme-preference", pref);
  } catch {
    // ignore
  }
}

function resolveTheme(pref: ThemePreference): Theme {
  if (pref === "system") return getOsTheme();
  return pref;
}

const THEME_COLORS: Record<Theme, string> = {
  dark: "#0f172a",
  light: "#f8fafc",
};

function syncThemeColor(theme: Theme): void {
  // Update every <meta name="theme-color"> tag so the notch/status-bar
  // always matches the currently applied theme, regardless of the OS setting.
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((el) => {
      el.setAttribute("content", THEME_COLORS[theme]);
    });
}

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
  syncThemeColor(theme);
}

/**
 * Resolve the correct preference on the client at initialisation time.
 * Used as the lazy useState initialiser — safe to call only on the client.
 */
function resolveInitialPreference(): ThemePreference {
  return readStoredPreference() ?? "system";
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
   * Reads localStorage (or falls back to 'system') so the correct preference
   * is available from the very first render.
   */
  const [preference, setPreferenceState] = useState<ThemePreference>(
    resolveInitialPreference,
  );

  // Derive the concrete applied theme from the current preference.
  const [theme, setThemeState] = useState<Theme>(() =>
    resolveTheme(resolveInitialPreference()),
  );

  /**
   * Apply the resolved theme to the DOM on first mount.
   * Only touches the DOM (a side-effect), never calls setState.
   */
  useEffect(() => {
    applyTheme(resolveTheme(preference));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally once — state is already correct from lazy init

  /**
   * Guard the theme-color meta tag against Next.js App Router overwriting it
   * on every client-side navigation. We observe mutations on <head> and
   * immediately correct the value whenever it drifts from the current theme.
   * This fires synchronously within the same animation frame, so there is
   * no visible flash.
   */
  useEffect(() => {
    const correct = THEME_COLORS[theme];

    const fix = () => {
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
        .forEach((el) => {
          if (el.getAttribute("content") !== correct) {
            el.setAttribute("content", correct);
          }
        });
    };

    // Run once on mount / theme change
    fix();

    const observer = new MutationObserver(fix);
    observer.observe(document.head, {
      childList: true,       // catch added/removed meta tags
      subtree: false,
      attributes: true,      // catch attribute changes on existing tags
      attributeFilter: ["content"],
    });

    return () => observer.disconnect();
  }, [theme]);

  /**
   * Public API — change the stored preference.
   * Immediately resolves and applies the concrete theme.
   */
  const setPreference = useCallback((pref: ThemePreference) => {
    const resolved = resolveTheme(pref);
    setPreferenceState(pref);
    setThemeState(resolved);
    applyTheme(resolved);
    savePreference(pref);
  }, []);

  /**
   * Quick toggle — always sets a concrete preference (never 'system').
   * Flips between light and dark based on the currently applied theme.
   */
  const toggleTheme = useCallback(() => {
    setPreference(theme === "dark" ? "light" : "dark");
  }, [theme, setPreference]);

  /**
   * Follow OS preference changes live.
   * Only takes effect when the stored preference is 'system'.
   */
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");

    const handleChange = (e: MediaQueryListEvent) => {
      // Re-read from state via a functional update to avoid stale closure.
      setPreferenceState((currentPref) => {
        if (currentPref === "system") {
          const next: Theme = e.matches ? "dark" : "light";
          setThemeState(next);
          applyTheme(next);
        }
        return currentPref; // preference itself does not change
      });
    };

    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  return (
    <ThemeContext.Provider
      value={{ theme, preference, setPreference, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}
