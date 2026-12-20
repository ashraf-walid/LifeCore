// app/features/suppliers/components/Toast.tsx
"use client";

import { useCallback, useRef, useState } from "react";

export type ToastTone = "info" | "success" | "error";
export interface ToastItem { id: number; text: string; tone: ToastTone }

/** Lightweight and non-blocking — an alert alternative on phone screens. */
export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback(
    (id: number) => setToasts((t) => t.filter((x) => x.id !== id)),
    []
  );

  const show = useCallback((text: string, tone: ToastTone = "info") => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, text, tone }]);
    const ttl = tone === "error" ? 7000 : 3800;
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ttl);
  }, []);

  return { toasts, show, dismiss };
}

const TONE_STYLES: Record<ToastTone, string> = {
  info: "bg-surface text-text border-border",
  success: "bg-emerald-500 text-white border-emerald-600",
  error: "bg-rose-500 text-white border-rose-600",
};

export function ToastViewport({
  toasts,
  dismiss,
}: {
  toasts: ToastItem[];
  dismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed inset-x-0 z-[90] flex flex-col items-center gap-2 px-4 pointer-events-none"
      style={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }}
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto w-full max-w-sm text-right whitespace-pre-line rounded-2xl border px-4 py-3 text-xs font-bold shadow-2xl transition-transform active:scale-[0.98] ${TONE_STYLES[t.tone]}`}
        >
          {t.text}
        </button>
      ))}
    </div>
  );
}
