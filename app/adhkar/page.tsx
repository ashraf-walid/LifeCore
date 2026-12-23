"use client";

// app/adhkar/page.tsx
// Morning/evening adhkar — selected adhkar with a tap counter per dhikr.
// Counters and the opened-stamp live in IndexedDB; opening the page clears
// the home-tile badge for the current period (morning from Fajr, evening
// from Asr, Damietta times).

import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import { ADHKAR } from "@/features/adhkar/adhkar";
import {
  currentAdhkarPeriod,
  type AdhkarPeriod,
} from "@/features/adhkar/prayerTimes";
import {
  getAdhkarCounts,
  getAdhkarHistory,
  markAdhkarOpened,
  saveAdhkarCounts,
  type AdhkarCounts,
  type AdhkarDayHistory,
  type PeriodStatus,
} from "@/features/adhkar/adhkar.repo";

const fmtTime = (d: Date) =>
  d.toLocaleTimeString("ar-EG", {
    timeZone: "Africa/Cairo",
    hour: "numeric",
    minute: "2-digit",
  });

export default function AdhkarPage() {
  const [now] = useState(() => new Date());
  const current = useMemo(() => currentAdhkarPeriod(now), [now]);
  const [period, setPeriod] = useState<AdhkarPeriod>(current.period);
  const [counts, setCounts] = useState<AdhkarCounts>({});
  const [loaded, setLoaded] = useState(false);
  // Completed adhkar collapse automatically; this holds the ones the user
  // manually re-opened (per period view).
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<AdhkarDayHistory[]>([]);

  // Opening the page = this period's adhkar were seen: clear the badge.
  useEffect(() => {
    void markAdhkarOpened(current.dateKey, current.period);
  }, [current]);

  // Load counters for the shown period (today's date for both tabs; the
  // evening tab after midnight still belongs to yesterday's period).
  const dateKeyFor = useCallback(
    (p: AdhkarPeriod) =>
      p === current.period
        ? current.dateKey
        : new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now),
    [current, now]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const saved = await getAdhkarCounts(dateKeyFor(period), period);
      if (!cancelled) {
        setCounts(saved);
        setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period, dateKeyFor]);

  const persist = useCallback(
    (next: AdhkarCounts) => {
      setCounts(next);
      void saveAdhkarCounts(dateKeyFor(period), period, next);
    },
    [period, dateKeyFor]
  );

  const increment = (id: string, target: number) => {
    const value = counts[id] ?? 0;
    if (value >= target) return;
    const next = { ...counts, [id]: value + 1 };
    persist(next);
    if (value + 1 === target && typeof navigator !== "undefined") {
      navigator.vibrate?.(60);
    }
  };

  const completeOne = (id: string, target: number) => {
    persist({ ...counts, [id]: target });
    navigator.vibrate?.(60);
  };

  const completeAll = () => {
    persist(Object.fromEntries(ADHKAR.map((d) => [d.id, d.target])));
    navigator.vibrate?.(80);
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Refresh the encouragement history whenever counters change.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const rows = await getAdhkarHistory(14);
      if (!cancelled) setHistory(rows);
    })();
    return () => {
      cancelled = true;
    };
  }, [counts]);

  const resetOne = (id: string) => {
    const next = { ...counts };
    delete next[id];
    persist(next);
  };

  const completed = ADHKAR.filter((d) => (counts[d.id] ?? 0) >= d.target).length;
  const allDone = completed === ADHKAR.length;

  return (
    <AppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto">
        {/* Header */}
        <div className="pt-1">
          <h1 className="text-xl font-bold">📿 أذكار الصباح والمساء</h1>
          <p className="text-sm text-text-muted mt-0.5">
            الفجر {fmtTime(current.fajr)} · العصر {fmtTime(current.asr)} — بتوقيت دمياط
          </p>
        </div>

        {/* Period toggle */}
        <div className="grid grid-cols-2 gap-1.5 bg-surface border border-border rounded-2xl p-1.5">
          {(
            [
              { id: "morning", label: "🌅 أذكار الصباح" },
              { id: "evening", label: "🌙 أذكار المساء" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setPeriod(tab.id); setExpanded(new Set()); }}
              className={`py-2.5 rounded-xl text-sm font-black transition-all active:scale-[0.98] ${
                period === tab.id
                  ? "bg-primary text-white shadow-sm"
                  : "text-text-muted"
              }`}
            >
              {tab.label}
              {current.period === tab.id && (
                <span className="block text-[10px] font-bold opacity-80">الوقت الحالي</span>
              )}
            </button>
          ))}
        </div>

        {/* Progress */}
        <div className="bg-surface border border-border rounded-2xl p-3.5">
          <div className="flex items-center justify-between text-sm font-bold">
            <span>{allDone ? "🎉 أتممت أذكار هذا الوقت" : "تقدمك"}</span>
            <span className="text-text-muted">
              {completed} من {ADHKAR.length}
            </span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-border overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${(completed / ADHKAR.length) * 100}%` }}
            />
          </div>
          {!allDone && loaded && (
            <button
              type="button"
              onClick={completeAll}
              className="mt-2.5 w-full py-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-sm font-black active:scale-[0.98] transition-transform"
            >
              ✓ تأكيد إتمام أذكار {period === "morning" ? "الصباح" : "المساء"} كلها
            </button>
          )}
          {completed > 0 && (
            <button
              type="button"
              onClick={() => persist({})}
              className="mt-2.5 text-[11px] font-bold text-text-muted hover:text-rose-500 transition-colors"
            >
              ↺ تصفير كل العدادات
            </button>
          )}
        </div>

        {/* Adhkar cards — tap to count */}
        <div className="space-y-3 pb-4">
          {ADHKAR.map((dhikr) => {
            const value = counts[dhikr.id] ?? 0;
            const done = value >= dhikr.target;
            if (done && !expanded.has(dhikr.id)) {
              return (
                <button
                  key={dhikr.id}
                  type="button"
                  onClick={() => toggleExpanded(dhikr.id)}
                  className="w-full bg-surface border border-emerald-500/40 rounded-2xl px-4 py-3 flex items-center justify-between gap-2 active:scale-[0.99] transition-transform"
                  aria-label={`فتح ${dhikr.title}`}
                >
                  <span className="font-black text-sm">✅ {dhikr.title}</span>
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    تم {dhikr.target > 1 ? `${dhikr.target}/${dhikr.target}` : ""} ▾
                  </span>
                </button>
              );
            }
            return (
              <div
                key={dhikr.id}
                className={`bg-surface border rounded-2xl p-4 transition-colors ${
                  done ? "border-emerald-500/40" : "border-border"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-black text-sm">
                    {done ? "✅ " : ""}
                    {dhikr.title}
                  </h2>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-bold text-text-muted">
                      {dhikr.target === 1 ? "مرة واحدة" : `${dhikr.target} مرات`}
                    </span>
                    {done && (
                      <button
                        type="button"
                        onClick={() => toggleExpanded(dhikr.id)}
                        className="w-7 h-7 flex items-center justify-center rounded-lg bg-border/40 text-xs active:scale-95 transition-transform"
                        aria-label={`طي ${dhikr.title}`}
                      >
                        ▴
                      </button>
                    )}
                  </span>
                </div>

                <p className="mt-2.5 text-[17px] leading-[2] font-medium">
                  {dhikr.text}
                </p>

                {dhikr.virtue && (
                  <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
                    {dhikr.virtue}
                  </p>
                )}

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => increment(dhikr.id, dhikr.target)}
                    disabled={!loaded || done}
                    className={`flex-1 py-3 rounded-xl font-black text-base transition-all active:scale-[0.98] ${
                      done
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-primary/10 text-primary"
                    }`}
                    aria-label={`عدّ ${dhikr.title}`}
                  >
                    {done ? "تم ✓" : `${value} / ${dhikr.target}`}
                  </button>
                  {!done && dhikr.target > 1 && (
                    <button
                      type="button"
                      onClick={() => completeOne(dhikr.id, dhikr.target)}
                      disabled={!loaded}
                      className="shrink-0 px-3 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-black active:scale-95 transition-transform"
                      aria-label={`تأكيد إتمام ${dhikr.title} كله`}
                    >
                      أتممته كله ✓
                    </button>
                  )}
                  {value > 0 && (
                    <button
                      type="button"
                      onClick={() => resetOne(dhikr.id)}
                      className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl bg-surface border border-border text-text-muted active:scale-95 transition-transform"
                      aria-label={`تصفير عداد ${dhikr.title}`}
                      title="تصفير العداد"
                    >
                      ↺
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Encouragement history — last 14 days */}
        <HistoryTable history={history} />
      </div>
    </AppShell>
  );
}

const STATUS_LABEL: Record<PeriodStatus, string> = {
  full: "✅ كاملة",
  partial: "🟡 جزئيًا",
  none: "—",
};

function HistoryTable({ history }: { history: AdhkarDayHistory[] }) {
  if (history.length === 0) return null;
  const fullDays = history.filter(
    (d) => d.morning === "full" && d.evening === "full"
  ).length;
  let streak = 0;
  for (const day of history) {
    if (day.morning === "full" && day.evening === "full") streak++;
    else if (streak === 0 && day === history[0]) continue; // today may still be in progress
    else break;
  }
  return (
    <div className="bg-surface border border-border rounded-2xl p-3.5 pb-2">
      <div className="flex items-center justify-between">
        <p className="font-black text-sm">🌿 سجل المداومة</p>
        <p className="text-[11px] font-bold text-text-muted">
          {streak > 0 ? `🔥 ${streak} ${streak === 1 ? "يوم كامل" : "أيام كاملة"} متتالية · ` : ""}
          {fullDays} من آخر {history.length} يوم كاملة
        </p>
      </div>
      <div className="mt-2 divide-y divide-border/60">
        {history.map((day) => {
          const label = new Date(`${day.dateKey}T12:00:00Z`).toLocaleDateString(
            "ar-EG",
            { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }
          );
          const both = day.morning === "full" && day.evening === "full";
          return (
            <div
              key={day.dateKey}
              className={`py-2 flex items-center justify-between gap-2 text-sm ${
                both ? "font-black" : ""
              }`}
            >
              <span className="min-w-0 truncate">
                {both ? "🌟 " : ""}
                {label}
              </span>
              <span className="shrink-0 text-[11px] font-bold text-text-muted">
                🌅 {STATUS_LABEL[day.morning]} · 🌙 {STATUS_LABEL[day.evening]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
