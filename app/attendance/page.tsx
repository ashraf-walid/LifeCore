"use client";

// app/attendance/page.tsx
// Work attendance table — one calendar per month; tap a day and mark it with
// small chips: shift (morning/evening), bonus, advance leave, official holiday
// (+ occasion), payday. Fridays are shaded as the usual weekly
// holiday unless marked otherwise. Everything saves instantly to
// IndexedDB; the editor chips can be hidden with the eye toggle.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import AppShell from "@/components/layout/AppShell";
import {
  deleteAttendanceDay,
  getMonthAttendance,
  getRangeAttendance,
  saveAttendanceDay,
} from "@/features/attendance/attendance.repo";
import type { AttendanceDay } from "@/features/attendance/types";

const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const CONTROLS_KEY = "attendance_controls_visible";
const RANGE_KEY = "attendance_stats_range";

const pad = (n: number) => String(n).padStart(2, "0");
const monthKeyOf = (y: number, m: number) => `${y}-${pad(m)}`;
const dateKeyOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function cairoToday(): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value ?? "0", 10);
  return { year: get("year"), month: get("month"), day: get("day") };
}

export default function AttendancePage() {
  const today = useMemo(() => cairoToday(), []);
  const [year, setYear] = useState(today.year);
  const [month, setMonth] = useState(today.month);
  const [records, setRecords] = useState<Record<string, AttendanceDay>>({});
  const [view, setView] = useState<"calendar" | "stats">("calendar");
  const [daysPopup, setDaysPopup] = useState<{
    title: string;
    records: AttendanceDay[];
  } | null>(null);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(
    dateKeyOf(today.year, today.month, today.day)
  );
  const [occasionDraft, setOccasionDraft] = useState<{ date: string; text: string } | null>(null);
  const controlsVisible = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("attendance-controls", onChange);
      return () => window.removeEventListener("attendance-controls", onChange);
    },
    () => {
      try {
        return localStorage.getItem(CONTROLS_KEY) !== "0";
      } catch {
        return true;
      }
    },
    () => true
  );

  const monthKey = monthKeyOf(year, month);

  const toggleControls = () => {
    try {
      localStorage.setItem(CONTROLS_KEY, controlsVisible ? "0" : "1");
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event("attendance-controls"));
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const rows = await getMonthAttendance(monthKey);
      if (!cancelled) setRecords(rows);
    })();
    return () => {
      cancelled = true;
    };
  }, [monthKey]);

  // ── Period statistics (from month → to month, remembered) ──
  const defaultRange = useMemo(
    () => ({
      from: monthKeyOf(today.year, today.month),
      to: monthKeyOf(today.year, today.month),
    }),
    [today]
  );
  const rangeRaw = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("attendance-range", onChange);
      return () => window.removeEventListener("attendance-range", onChange);
    },
    () => {
      try {
        return localStorage.getItem(RANGE_KEY);
      } catch {
        return null;
      }
    },
    () => null
  );
  const range = useMemo(() => {
    try {
      const parsed = rangeRaw ? JSON.parse(rangeRaw) : null;
      if (typeof parsed?.from === "string" && typeof parsed?.to === "string") {
        return parsed as { from: string; to: string };
      }
    } catch {
      // ignore
    }
    return defaultRange;
  }, [rangeRaw, defaultRange]);
  const [rangeRecords, setRangeRecords] = useState<AttendanceDay[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const rows = await getRangeAttendance(range.from, range.to);
      if (!cancelled) setRangeRecords(rows);
    })();
    return () => {
      cancelled = true;
    };
  }, [range, records]);

  const updateRange = (next: { from: string; to: string }) => {
    try {
      localStorage.setItem(RANGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event("attendance-range"));
  };

  const rangeStats = useMemo(
    () => ({
      total: rangeRecords.filter((r) => r.shift).length,
      morning: rangeRecords.filter((r) => r.shift === "morning").length,
      evening: rangeRecords.filter((r) => r.shift === "evening").length,
      bonuses: rangeRecords.filter((r) => r.bonus).length,
      advanceLeave: rangeRecords.filter((r) => r.advanceLeave).length,
      holidays: rangeRecords.filter((r) => r.officialHoliday !== undefined),
      paydays: rangeRecords.filter((r) => r.payday).length,
    }),
    [rangeRecords]
  );

  const moveMonth = (delta: number) => {
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth() + 1);
    setSelected(null);
  };

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sunday

  const stats = useMemo(() => {
    const list = Object.values(records);
    return {
      total: list.filter((r) => r.shift).length,
      morning: list.filter((r) => r.shift === "morning").length,
      evening: list.filter((r) => r.shift === "evening").length,
      bonuses: list.filter((r) => r.bonus).length,
      advanceLeave: list.filter((r) => r.advanceLeave).length,
      holidays: list.filter((r) => r.officialHoliday !== undefined).length,
    };
  }, [records]);

  const holidaysThisMonth = useMemo(
    () =>
      Object.values(records)
        .filter((r) => r.officialHoliday !== undefined)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [records]
  );

  const selectedRecord = selected ? records[selected] : undefined;

  const occasionText =
    occasionDraft?.date === selected
      ? occasionDraft.text
      : (selectedRecord?.officialHoliday ?? "");

  const apply = async (patch: Partial<AttendanceDay>) => {
    if (!selected) return;
    const base: AttendanceDay = selectedRecord ?? {
      date: selected,
      bonus: false,
      updatedAt: 0,
    };
    const saved = await saveAttendanceDay({ ...base, ...patch, date: selected });
    setRecords((prev) => {
      const next = { ...prev };
      if (saved) next[selected] = saved;
      else delete next[selected];
      return next;
    });
  };

  const remove = async () => {
    if (!selected) return;
    await deleteAttendanceDay(selected);
    setRecords((prev) => {
      const next = { ...prev };
      delete next[selected];
      return next;
    });
  };

  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(
    "ar-EG",
    { month: "long", year: "numeric", timeZone: "UTC" }
  );
  const selectedLabel = selected
    ? new Date(`${selected}T12:00:00Z`).toLocaleDateString("ar-EG", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "UTC",
      })
    : null;

  const statBox = (
    label: string,
    value: number,
    icon: string,
    popupRecords?: AttendanceDay[]
  ) => (
    <button
      type="button"
      disabled={!popupRecords || value === 0}
      onClick={() =>
        popupRecords &&
        setDaysPopup({
          title: `${icon} ${label} (${value})`,
          records: [...popupRecords].sort((a, b) => a.date.localeCompare(b.date)),
        })
      }
      className="bg-surface border border-border rounded-2xl py-2.5 text-center active:scale-[0.97] transition-transform disabled:opacity-100"
      aria-label={value > 0 ? `عرض أيام ${label}` : label}
    >
      <p className="text-lg font-black leading-none">
        {icon} {value}
      </p>
      <p className="text-[10px] font-bold text-text-muted mt-1">{label}</p>
    </button>
  );

  const monthList = Object.values(records);
  const rangeList = rangeRecords;

  const chip = (
    label: string,
    active: boolean,
    activeClass: string,
    onClick: () => void,
    disabled = false
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`px-2.5 py-1.5 rounded-full text-[11px] font-black transition-all active:scale-95 disabled:opacity-40 ${
        active ? `${activeClass} text-white shadow-sm` : "bg-border/40 text-text-muted"
      }`}
    >
      {label}
    </button>
  );

  return (
    <AppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto">
        <div className="pt-1">
          <h1 className="text-xl font-bold">📅 حضور العمل</h1>
          <p className="text-sm text-text-muted mt-0.5">
            دوس على أي يوم لتحديد ورديته ومكافأته وإجازاته
          </p>
        </div>

        {/* Module tabs */}
        <div className="grid grid-cols-2 gap-1.5 bg-surface border border-border rounded-2xl p-1.5">
          {(
            [
              ["calendar", "📅 التقويم"],
              ["stats", "📊 إحصائيات الفترة"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`py-2 rounded-xl text-sm font-black transition-all active:scale-[0.98] ${
                view === key
                  ? "bg-primary text-white shadow-sm"
                  : "text-text-muted"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {view === "calendar" && (
          <>
        {/* Month navigation */}
        <div className="flex items-center justify-between bg-surface border border-border rounded-2xl px-2 py-1.5">
          <button
            type="button"
            onClick={() => moveMonth(-1)}
            aria-label="الشهر السابق"
            className="w-9 h-9 flex items-center justify-center rounded-xl text-text-muted active:scale-95 transition-transform"
          >
            ›
          </button>
          <p className="font-black text-sm">{monthLabel}</p>
          <button
            type="button"
            onClick={() => moveMonth(1)}
            aria-label="الشهر التالي"
            className="w-9 h-9 flex items-center justify-center rounded-xl text-text-muted active:scale-95 transition-transform"
          >
            ‹
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-1.5">
          {statBox("أيام الحضور", stats.total, "✅", monthList.filter((r) => r.shift))}
          {statBox("صباحية", stats.morning, "☀️", monthList.filter((r) => r.shift === "morning"))}
          {statBox("مسائية", stats.evening, "🌙", monthList.filter((r) => r.shift === "evening"))}
          {statBox("مكافآت", stats.bonuses, "⭐", monthList.filter((r) => r.bonus))}
        </div>
        {(stats.advanceLeave > 0 || stats.holidays > 0) && (
          <div className="flex items-center justify-center gap-1.5 -mt-2">
            {stats.advanceLeave > 0 && (
              <button
                type="button"
                onClick={() =>
                  setDaysPopup({
                    title: `🏖️ إجازة مقدمة (${stats.advanceLeave})`,
                    records: monthList
                      .filter((r) => r.advanceLeave)
                      .sort((a, b) => a.date.localeCompare(b.date)),
                  })
                }
                className="px-2.5 py-1.5 rounded-full bg-surface border border-border text-[11px] font-black active:scale-95 transition-transform"
              >
                🏖️ إجازة مقدمة: {stats.advanceLeave}
              </button>
            )}
            {stats.holidays > 0 && (
              <button
                type="button"
                onClick={() =>
                  setDaysPopup({
                    title: `🎉 أجازات رسمية (${stats.holidays})`,
                    records: monthList
                      .filter((r) => r.officialHoliday !== undefined)
                      .sort((a, b) => a.date.localeCompare(b.date)),
                  })
                }
                className="px-2.5 py-1.5 rounded-full bg-surface border border-border text-[11px] font-black active:scale-95 transition-transform"
              >
                🎉 أجازات رسمية: {stats.holidays}
              </button>
            )}
          </div>
        )}

        {/* Calendar — swipe left/right to move between months */}
        <div
          className="bg-surface border border-border rounded-2xl p-2.5 touch-pan-y"
          onTouchStart={(e) => {
            const t = e.touches[0];
            swipeRef.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchEnd={(e) => {
            const start = swipeRef.current;
            swipeRef.current = null;
            if (!start) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;
            if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            moveMonth(dx < 0 ? 1 : -1);
          }}
        >
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((d, i) => (
              <p
                key={d}
                className={`text-[10px] font-black py-1 ${
                  i === 5 ? "text-rose-500" : "text-text-muted"
                }`}
              >
                {d}
              </p>
            ))}
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const date = dateKeyOf(year, month, day);
              const record = records[date];
              const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
              const isFriday = weekday === 5;
              const isToday =
                year === today.year && month === today.month && day === today.day;
              const isSelected = selected === date;
              const icons = [
                record?.shift === "morning" ? "☀️" : record?.shift === "evening" ? "🌙" : "",
                record?.advanceLeave ? "🏖️" : "",
                record?.officialHoliday !== undefined ? "🎉" : "",
                record?.bonus ? "⭐" : "",
                record?.payday ? "💰" : "",
              ]
                .filter(Boolean)
                .join("");
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setSelected(date)}
                  aria-label={date}
                  className={`relative aspect-square rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 ${
                    isSelected
                      ? "bg-primary text-white shadow-sm"
                      : record?.shift === "morning"
                        ? "bg-amber-500/10"
                        : record?.shift === "evening"
                          ? "bg-indigo-500/10"
                          : record?.officialHoliday !== undefined
                            ? "bg-emerald-500/10"
                            : record?.advanceLeave
                              ? "bg-sky-500/10"
                              : isFriday
                                ? "bg-rose-500/10"
                                : "hover:bg-border/40"
                  } ${isToday && !isSelected ? "ring-2 ring-primary/50" : ""}`}
                >
                  <span
                    className={`text-sm font-black leading-none ${
                      isFriday && !isSelected && !record?.shift ? "text-rose-500" : ""
                    }`}
                  >
                    {day}
                  </span>
                  <span className="text-[9px] leading-none h-3">{icons}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Official holidays this month */}
        {holidaysThisMonth.length > 0 && (
          <div className="bg-surface border border-border rounded-2xl p-3.5">
            <p className="font-black text-sm mb-1.5">🎉 الأجازات الرسمية هذا الشهر</p>
            <div className="space-y-1">
              {holidaysThisMonth.map((r) => (
                <button
                  key={r.date}
                  type="button"
                  onClick={() => setSelected(r.date)}
                  className="w-full flex items-center justify-between text-sm py-1 text-right active:opacity-70"
                >
                  <span className="font-bold">{r.officialHoliday || "أجازة رسمية"}</span>
                  <span className="text-text-muted text-xs">
                    {new Date(`${r.date}T12:00:00Z`).toLocaleDateString("ar-EG", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      timeZone: "UTC",
                    })}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Selected day editor — compact chips, hideable */}
        {selected && (
          <div className="bg-surface border border-border rounded-2xl p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-black text-sm">{selectedLabel}</p>
              <button
                type="button"
                onClick={toggleControls}
                aria-label={controlsVisible ? "إخفاء الاختيارات" : "إظهار الاختيارات"}
                title={controlsVisible ? "إخفاء الاختيارات" : "إظهار الاختيارات"}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-border/40 text-sm active:scale-95 transition-transform"
              >
                {controlsVisible ? "🙈" : "👁️"}
              </button>
            </div>

            {controlsVisible && (
              <div className="mt-2.5 space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {chip(
                    "☀️ صباحية",
                    selectedRecord?.shift === "morning",
                    "bg-amber-500",
                    () =>
                      void apply({
                        shift:
                          selectedRecord?.shift === "morning" ? undefined : "morning",
                      })
                  )}
                  {chip(
                    "🌙 مسائية",
                    selectedRecord?.shift === "evening",
                    "bg-indigo-500",
                    () =>
                      void apply({
                        shift:
                          selectedRecord?.shift === "evening" ? undefined : "evening",
                      })
                  )}
                  {chip(
                    "⭐ مكافأة",
                    !!selectedRecord?.bonus,
                    "bg-amber-500",
                    () => void apply({ bonus: !selectedRecord?.bonus }),
                    !selectedRecord?.shift
                  )}
                  {chip(
                    "🏖️ إجازة مقدمة",
                    !!selectedRecord?.advanceLeave,
                    "bg-sky-500",
                    () =>
                      void apply({ advanceLeave: !selectedRecord?.advanceLeave })
                  )}
                  {chip(
                    "🎉 أجازة رسمية",
                    selectedRecord?.officialHoliday !== undefined,
                    "bg-emerald-500",
                    () =>
                      void apply({
                        officialHoliday:
                          selectedRecord?.officialHoliday !== undefined
                            ? undefined
                            : occasionText,
                      })
                  )}
                  {chip(
                    "💰 يوم القبض",
                    !!selectedRecord?.payday,
                    "bg-teal-500",
                    () => void apply({ payday: !selectedRecord?.payday })
                  )}
                  {selectedRecord && (
                    <button
                      type="button"
                      onClick={() => void remove()}
                      className="px-2.5 py-1.5 rounded-full text-[11px] font-black bg-rose-500/10 text-rose-500 active:scale-95 transition-transform"
                    >
                      حذف الكل
                    </button>
                  )}
                </div>

                {selectedRecord?.officialHoliday !== undefined && (
                  <input
                    value={occasionText}
                    onChange={(e) =>
                      selected && setOccasionDraft({ date: selected, text: e.target.value })
                    }
                    onBlur={() => void apply({ officialHoliday: occasionText.trim() })}
                    placeholder="مناسبة الأجازة… مثال: عيد الفطر"
                    className="w-full bg-border/30 border border-border rounded-xl px-3 py-2 text-sm font-bold outline-none placeholder:text-text-muted placeholder:font-normal"
                  />
                )}
              </div>
            )}
          </div>
        )}

          </>
        )}

        {/* Period statistics — separate module */}
        {view === "stats" && (
          <div className="bg-surface border border-border rounded-2xl p-3.5 space-y-3">
            <p className="font-black text-sm">📊 إحصائيات فترة</p>
            <div className="flex items-center gap-2 text-[11px] font-black text-text-muted">
              <span>من</span>
              <input
                type="month"
                value={range.from}
                onChange={(e) =>
                  e.target.value && updateRange({ ...range, from: e.target.value })
                }
                className="flex-1 min-w-0 bg-border/30 border border-border rounded-lg px-2 py-1.5 text-xs font-bold outline-none"
                aria-label="من شهر"
              />
              <span>إلى</span>
              <input
                type="month"
                value={range.to}
                onChange={(e) =>
                  e.target.value && updateRange({ ...range, to: e.target.value })
                }
                className="flex-1 min-w-0 bg-border/30 border border-border rounded-lg px-2 py-1.5 text-xs font-bold outline-none"
                aria-label="إلى شهر"
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {statBox("أيام الحضور", rangeStats.total, "✅", rangeList.filter((r) => r.shift))}
              {statBox("صباحية", rangeStats.morning, "☀️", rangeList.filter((r) => r.shift === "morning"))}
              {statBox("مسائية", rangeStats.evening, "🌙", rangeList.filter((r) => r.shift === "evening"))}
              {statBox("مكافآت", rangeStats.bonuses, "⭐", rangeList.filter((r) => r.bonus))}
            </div>
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {(
                [
                  ["🏖️ إجازة مقدمة", rangeStats.advanceLeave, rangeList.filter((r) => r.advanceLeave)],
                  ["🎉 أجازات رسمية", rangeStats.holidays.length, rangeStats.holidays],
                  ["💰 أيام قبض", rangeStats.paydays, rangeList.filter((r) => r.payday)],
                ] as const
              ).map(([label, value, list]) => (
                <button
                  key={label}
                  type="button"
                  disabled={value === 0}
                  onClick={() =>
                    setDaysPopup({
                      title: `${label} (${value})`,
                      records: [...list].sort((a, b) => a.date.localeCompare(b.date)),
                    })
                  }
                  className="px-2.5 py-1.5 rounded-full bg-border/30 border border-border text-[11px] font-black active:scale-95 transition-transform disabled:opacity-60"
                >
                  {label}: {value}
                </button>
              ))}
            </div>
            {rangeStats.holidays.length > 0 && (
              <div className="space-y-1 border-t border-border pt-2">
                {rangeStats.holidays.map((r) => (
                  <div
                    key={r.date}
                    className="flex items-center justify-between text-sm py-0.5"
                  >
                    <span className="font-bold">
                      🎉 {r.officialHoliday || "أجازة رسمية"}
                    </span>
                    <span className="text-text-muted text-xs">
                      {new Date(`${r.date}T12:00:00Z`).toLocaleDateString("ar-EG", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                        timeZone: "UTC",
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Days popup — tapping any stat lists its days */}
      {daysPopup && (
        <div
          className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))]"
          onClick={() => setDaysPopup(null)}
          role="dialog"
          aria-modal="true"
          aria-label={daysPopup.title}
        >
          <div
            className="bg-surface border border-border rounded-3xl w-full max-w-md max-h-[75vh] flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <p className="font-black">{daysPopup.title}</p>
              <button
                type="button"
                onClick={() => setDaysPopup(null)}
                className="w-8 h-8 flex items-center justify-center rounded-lg bg-border/40 active:scale-95 transition-transform"
                aria-label="إغلاق"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto px-4 py-2 divide-y divide-border/60">
              {daysPopup.records.map((r) => {
                const icons = [
                  r.shift === "morning" ? "☀️" : r.shift === "evening" ? "🌙" : "",
                  r.advanceLeave ? "🏖️" : "",
                  r.officialHoliday !== undefined ? "🎉" : "",
                  r.bonus ? "⭐" : "",
                  r.payday ? "💰" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <button
                    key={r.date}
                    type="button"
                    onClick={() => {
                      const [y, m] = r.date.split("-").map(Number);
                      setYear(y);
                      setMonth(m);
                      setSelected(r.date);
                      setView("calendar");
                      setDaysPopup(null);
                    }}
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-right active:opacity-70"
                  >
                    <span className="font-bold text-sm">
                      {new Date(`${r.date}T12:00:00Z`).toLocaleDateString("ar-EG", {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                        timeZone: "UTC",
                      })}
                      {r.officialHoliday ? (
                        <span className="block text-[11px] font-bold text-text-muted">
                          {r.officialHoliday}
                        </span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-sm">{icons}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
