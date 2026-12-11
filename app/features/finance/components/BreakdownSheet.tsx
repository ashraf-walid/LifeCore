"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatMoney, formatMonthLabel, shiftMonthKey } from "../utils";
import Portal from "./Portal";
import {
  fetchFinanceVersion,
  isCachedViewFresh,
  readCachedView,
  writeCachedView,
} from "../hooks/useFinanceData";

type Op = "+" | "-" | "=";
interface FormulaRow { label: string; value: number; op: Op }
interface BreakdownItem {
  label: string;
  sublabel?: string;
  value: number;
  ref?: { type: "person" | "product" | "transaction" | "wallet"; id: string };
  metricKey?: string;
}
interface Breakdown {
  metric: string;
  title: string;
  definition: string;
  formula: FormulaRow[];
  items: BreakdownItem[];
  total: number;
  emptyMessage?: string;
}

type Scope = "all" | "business" | "personal";

interface Props {
  metric: string | null;
  scope: Scope;
  month?: string;
  /** Today's "YYYY-MM" key — shown as the "current month" anchor. */
  currentMonthKey?: string;
  /** Browsing another month is lifted to the page so the hero follows. */
  onMonthChange?: (month: string | null) => void;
  onClose: () => void;
  onOpenMetric: (metric: string) => void;
  onOpenPerson: (id: string) => void;
  onOpenProduct: (id: string) => void;
  onShowTransactions?: (scope: "business" | "personal", metric: string) => void;
}

const TX_FOOTER: Record<string, "business" | "personal"> = {
  income: "personal",
  personalExpenses: "personal",
  netProfit: "business",
  profitThisMonth: "business",
};

// Only these metrics are computed over a month window — for everything else a
// month navigator would be a no-op, so it is not offered.
const MONTH_SCOPED = new Set(["profitThisMonth", "income", "personalExpenses", "personalNet"]);

export default function BreakdownSheet({
  metric, scope, month, currentMonthKey, onMonthChange,
  onClose, onOpenMetric, onOpenPerson, onOpenProduct, onShowTransactions,
}: Props) {
  const [data, setData] = useState<Breakdown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragY, setDragY] = useState(0);
  const startY = useRef<number | null>(null);
  const poppedRef = useRef(false);
  const isOpen = metric !== null;

  // ── Month browsing (month-scoped metrics only) ────────────
  const browseMonth =
    metric && month && onMonthChange && MONTH_SCOPED.has(metric) ? month : null;
  const atCurrentMonth = !!currentMonthKey && browseMonth === currentMonthKey;

  // ── Fetch (lazy, per tapped metric) ───────────────────────
  const load = useCallback(async (m: string, signal?: AbortSignal) => {
    setError(null);
    // Persistent, version-gated cache: a previously opened breakdown renders
    // instantly; the skeleton shows only on its first-ever open.
    const cacheKey = `breakdown_${m}_${scope}_${month ?? "current"}`;
    const cached = readCachedView<Breakdown>(cacheKey);
    if (cached?.data) {
      setData(cached.data);
      setLoading(false);
    } else {
      setLoading(true);
      setData(null);
    }
    const version = await fetchFinanceVersion();
    if (signal?.aborted) return;
    if (isCachedViewFresh(cached, version)) return; // unchanged — no download
    if (!version && cached?.data) return; // offline — cached view stays
    try {
      const q = new URLSearchParams({ metric: m, scope });
      if (month) q.set("month", month);
      const res = await fetch(`/api/finance/summary/breakdown?${q.toString()}`, {
        cache: "no-store",
        signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "تعذّر تحميل التفاصيل");
      const fresh = (json?.data ?? json) as Breakdown;
      setData(fresh);
      writeCachedView(cacheKey, fresh, version);
    } catch (e: unknown) {
      if ((e as Error)?.name === "AbortError") return;
      if (!cached?.data) setError((e as Error)?.message || "تعذّر تحميل التفاصيل");
    } finally {
      setLoading(false);
    }
  }, [scope, month]);

  useEffect(() => {
    if (!metric) return;
    const ctrl = new AbortController();
    load(metric, ctrl.signal);
    return () => ctrl.abort();
  }, [metric, load]);

  // ── Android/browser back closes the sheet ─────────────────
  useEffect(() => {
    if (!isOpen) return;
    poppedRef.current = false;
    window.history.pushState({ breakdown: true }, "");
    const onPop = () => {
      poppedRef.current = true;
      onClose();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (!poppedRef.current && window.history.state?.breakdown) window.history.back();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // ── Lock body scroll while open ───────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isOpen]);

  if (!isOpen) return null;

  const close = () => {
    if (window.history.state?.breakdown) window.history.back();
    else onClose();
  };

  // ── Swipe down on the handle ──────────────────────────────
  const onTouchStart = (e: React.TouchEvent) => { startY.current = e.touches[0].clientY; };
  const onTouchMove = (e: React.TouchEvent) => {
    if (startY.current === null) return;
    const dy = e.touches[0].clientY - startY.current;
    setDragY(dy > 0 ? dy : 0);
  };
  const onTouchEnd = () => {
    if (dragY > 100) close();
    setDragY(0);
    startY.current = null;
  };

  const isTappable = (it: BreakdownItem) =>
    !!it.metricKey || it.ref?.type === "person" || it.ref?.type === "product";

  const handleItem = (it: BreakdownItem) => {
    if (it.metricKey) return onOpenMetric(it.metricKey);
    if (it.ref?.type === "person") return onOpenPerson(it.ref.id);
    if (it.ref?.type === "product") return onOpenProduct(it.ref.id);
  };

  const footerScope = metric ? TX_FOOTER[metric] : undefined;

  return (
    <Portal>
    <div className="fixed inset-0 z-[100]" dir="rtl">
      <div className="absolute inset-0 bg-black/50" onClick={close} />
      <div
        className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl bg-surface text-text shadow-xl"
        style={{
          transform: `translateY(${dragY}px)`,
          transition: dragY ? "none" : "transform 0.2s",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
        role="dialog"
        aria-modal="true"
      >
        {/* Handle + close */}
        <div
          className="flex shrink-0 items-center justify-between px-4 pb-1 pt-2"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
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
          {/* Month navigator — stays put while the figures reload, so months
              can be flipped quickly without waiting for each request. */}
          {browseMonth && (
            <div className="mb-3 flex items-stretch gap-1 rounded-xl border border-border bg-bg p-1">
              <button
                type="button"
                onClick={() => onMonthChange?.(shiftMonthKey(browseMonth, -1))}
                aria-label="الشهر السابق"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg font-bold text-text-muted active:scale-95"
              >
                ›
              </button>
              <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-1" aria-live="polite">
                <span className="truncate text-xs font-bold">{formatMonthLabel(browseMonth)}</span>
                {!atCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => onMonthChange?.(null)}
                    className="text-[10px] font-bold text-primary active:opacity-60"
                  >
                    ↩ العودة للشهر الحالي
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onMonthChange?.(shiftMonthKey(browseMonth, 1))}
                disabled={atCurrentMonth}
                aria-label="الشهر التالي"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg font-bold ${atCurrentMonth ? "text-border" : "text-text-muted active:scale-95"}`}
              >
                ‹
              </button>
            </div>
          )}

          {loading && (
            <div className="space-y-3 py-4">
              <div className="h-6 w-1/2 animate-pulse rounded bg-border/60" />
              <div className="h-4 w-full animate-pulse rounded bg-border/60" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-border/60" />
              <div className="h-12 w-full animate-pulse rounded bg-border/60" />
            </div>
          )}

          {error && !loading && (
            <div className="py-6 text-center">
              <p className="mb-3 text-sm text-red-600">{error}</p>
              <button
                onClick={() => metric && load(metric)}
                className="min-h-[44px] rounded-lg bg-primary px-5 text-sm text-white"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {data && !loading && (
            <>
              <h2 className="text-base font-semibold">{data.title}</h2>
              <p className="mb-3 text-3xl font-bold tabular-nums">{formatMoney(data.total)}</p>

              <h3 className="mb-1 text-xs font-semibold text-text-muted">ما هذا؟</h3>
              <p className="mb-4 text-sm leading-relaxed">{data.definition}</p>

              {data.formula.length > 0 && (
                <>
                  <h3 className="mb-1 text-xs font-semibold text-text-muted">كيف حُسب؟</h3>
                  <div className="mb-4 rounded-xl bg-bg p-3">
                    {data.formula.map((r, i) => (
                      <div
                        key={i}
                        className={`flex items-center justify-between py-1 text-sm ${
                          r.op === "=" ? "mt-1 border-t border-border pt-2 font-bold" : ""
                        }`}
                      >
                        <span>{r.label}</span>
                        <span className="tabular-nums" dir="ltr">
                          {r.op} {formatMoney(Math.abs(r.value))}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <h3 className="mb-1 text-xs font-semibold text-text-muted">التفاصيل</h3>
              {data.items.length === 0 ? (
                <p className="py-4 text-center text-sm text-text-muted">
                  {data.emptyMessage || "لا توجد عناصر"}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.items.map((it, i) => {
                    const inner = (
                      <div className="flex w-full items-center justify-between gap-3 py-3 text-right">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{it.label}</div>
                          {it.sublabel && (
                            <div className="truncate text-xs text-text-muted">{it.sublabel}</div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-sm font-semibold tabular-nums">
                            {formatMoney(it.value)}
                          </span>
                          {isTappable(it) && <span className="text-text-muted">‹</span>}
                        </div>
                      </div>
                    );
                    return (
                      <li key={i}>
                        {isTappable(it) ? (
                          <button
                            onClick={() => handleItem(it)}
                            className="block min-h-[44px] w-full active:bg-bg"
                          >
                            {inner}
                          </button>
                        ) : (
                          inner
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {footerScope && onShowTransactions && (
                <button
                  onClick={() => {
                    onShowTransactions(footerScope, metric as string);
                    close();
                  }}
                  className="mt-4 min-h-[44px] w-full rounded-xl bg-primary text-sm font-medium text-white"
                >
                  عرض المعاملات
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
    </Portal>
  );
}
