"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "@/components/ThemeProvider";

// useSyncExternalStore with a no-op subscribe and different server/client
// snapshots is the idiomatic React way to read client-only state without
// triggering the "setState inside effect" lint rule or hydration mismatches.
function useIsMounted(): boolean {
  return useSyncExternalStore(
    () => () => {}, // subscribe: no-op, we never need to re-subscribe
    () => true, // client snapshot: always mounted on the client
    () => false, // server snapshot: never mounted on the server
  );
}

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isMounted = useIsMounted();

  // Render a same-size placeholder during SSR / before hydration so the
  // layout does not shift when the real button appears.
  if (!isMounted) {
    return <div className="w-9 h-9" aria-hidden="true" />;
  }

  const isDark = theme === "dark";

  return (
    <button
      onClick={toggleTheme}
      aria-label={
        isDark ? "التبديل إلى الوضع الفاتح" : "التبديل إلى الوضع الداكن"
      }
      className="
        w-9 h-9 flex items-center justify-center
        rounded-xl bg-surface border border-border
        text-text-muted hover:text-text
        transition-colors active:scale-95
      "
    >
      {isDark ? (
        /* Sun — clicking will switch to light mode */
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <line x1="12" y1="2" x2="12" y2="4" />
          <line x1="12" y1="20" x2="12" y2="22" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="2" y1="12" x2="4" y2="12" />
          <line x1="20" y1="12" x2="22" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </svg>
      ) : (
        /* Moon — clicking will switch to dark mode */
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}
