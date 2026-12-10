"use client";

// app/features/finance/components/InsightsSheet.tsx
// Bottom sheet holding the server-built observations for the active scope.
// They live here — behind a small 💡 header trigger — instead of sitting in
// the main page flow, so the overview stays uncluttered. The page passes the
// list already filtered by scope. Texts carry no amounts, so the sheet is
// reachable without unlocking the sensitive figures.

import { useEffect, useRef } from "react";
import type { ClientInsight } from "@/features/finance/client-types";
import Portal from "./Portal";

interface Props {
  insights: ClientInsight[];
  isOpen: boolean;
  onClose: () => void;
  onOpenMetric: (metric: string) => void;
}

export default function InsightsSheet({ insights, isOpen, onClose, onOpenMetric }: Props) {
  const poppedRef = useRef(false);

  // ── Android/browser back closes the sheet ─────────────────
  useEffect(() => {
    if (!isOpen) return;
    poppedRef.current = false;
    window.history.pushState({ insights: true }, "");
    const onPop = () => {
      poppedRef.current = true;
      onClose();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (!poppedRef.current && window.history.state?.insights) window.history.back();
    };
  }, [isOpen, onClose]);

  // ── Lock body scroll while open ───────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isOpen]);

  if (!isOpen) return null;

  const close = () => {
    if (window.history.state?.insights) window.history.back();
    else onClose();
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[100]">
        <div className="absolute inset-0 bg-black/50" onClick={close} />
        <div
          className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl bg-surface text-text shadow-xl"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          role="dialog"
          aria-modal="true"
        >
          {/* Handle + close */}
          <div className="flex shrink-0 items-center justify-between px-4 pb-1 pt-2">
            <div className="w-11" />
            <div className="h-1.5 w-10 rounded-full bg-border" />
            <button
              onClick={close}
              aria-label="إغلاق"
              className="flex h-11 w-11 items-center justify-center text-xl opacity-60"
            >
              ✕
            </button>
          </div>

          <div className="overflow-y-auto overscroll-contain px-4 pb-4">
            <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
              <span>💡</span>
              <span>ملاحظات</span>
            </h2>

            {insights.length === 0 ? (
              <p className="py-6 text-center text-sm text-text-muted">لا توجد ملاحظات حالياً</p>
            ) : (
              <ul className="divide-y divide-border">
                {insights.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      disabled={!i.metric}
                      onClick={() => i.metric && onOpenMetric(i.metric)}
                      className="flex min-h-[52px] w-full items-center gap-2 py-3 text-right text-sm font-bold text-text disabled:cursor-default active:bg-bg"
                    >
                      <span className="shrink-0">{i.tone === "warn" ? "⚠️" : "ℹ️"}</span>
                      <span className="flex-1 leading-snug">{i.text}</span>
                      {i.metric && <span className="shrink-0 text-text-muted opacity-50">‹</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
