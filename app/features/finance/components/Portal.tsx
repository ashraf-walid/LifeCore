"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export default function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // Render only after mount: document.body isn't available during SSR, and
    // rendering the portal on the client's first pass would break hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);
  if (!mounted) return null;
  // Portaled nodes land on <body>, outside the app shell — set `dir` explicitly
  // so RTL holds even if the direction is ever changed on a wrapper. Theme
  // colours (bg-surface / text-text / border-border) come from the CSS variables
  // declared on :root, which body still inherits, so light and dark both work.
  return createPortal(<div dir="rtl">{children}</div>, document.body);
}
