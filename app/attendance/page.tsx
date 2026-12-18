"use client";

// app/attendance/page.tsx
// جدول حضور العمل — one calendar per month; tap a day to mark it
// morning/evening shift and whether it earned a مكافأة. Everything saves
// instantly to IndexedDB, no save buttons, no big controls.

import { useEffect, useMemo, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import {
  deleteAttendanceDay,
  getMonthAttendance,
  setAttendanceDay,
} from "@/features/attendance/attendance.repo";
import type { AttendanceDay, Shift } from "@/features/attendance/types";

const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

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
  const [selected, setSelected] = useState<string | null>(
    dateKeyOf(today.year, today.month, today.day)
  );

  const monthKey = monthKeyOf(year, month);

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
      total: list.length,
      morning: list.filter((r) => r.shift === "morning").length,
      evening: list.filter((r) => r.shift === "evening").length,
      bonuses: list.filter((r) => r.bonus).length,
    };
  }, [records]);

  const selectedRecord = selected ? records[selected] : undefined;

  const save = async (date: string, shift: Shift, bonus: boolean) => {
    const record = await setAttendanceDay(date, shift, bonus);
    setRecords((prev) => ({ ...prev, [date]: record }));
  };

  const remove = async (date: string) => {
    await deleteAttendanceDay(date);
    setRecords((prev) => {
      const next = { ...prev };
      delete next[date];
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

  const statBox = (label: string, value: number, icon: string) => (
    <div className="bg-surface border border-border rounded-2xl py-2.5 text-center">
      <p className="text-lg font-black leading-none">
        {icon} {value}
      </p>
      <p className="text-[10px] font-bold text-text-muted mt-1">{label}</p>
    </div>
  );

  return (
    <AppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto">
        <div className="pt-1">
          <h1 className="text-xl font-bold">📅 حضور العمل</h1>
          <p className="text-sm text-text-muted mt-0.5">
            دوس على أي يوم لتحديد ورديته ومكافأته
          </p>
        </div>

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
          {statBox("أيام الحضور", stats.total, "✅")}
          {statBox("صباحية", stats.morning, "☀️")}
          {statBox("مسائية", stats.evening, "🌙")}
          {statBox("مكافآت", stats.bonuses, "⭐")}
        </div>

        {/* Calendar */}
        <div className="bg-surface border border-border rounded-2xl p-2.5">
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((d) => (
              <p key={d} className="text-[10px] font-black text-text-muted py-1">
                {d}
              </p>
            ))}
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const date = dateKeyOf(year, month, day);
              const record = records[date];
              const isToday =
                year === today.year && month === today.month && day === today.day;
              const isSelected = selected === date;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setSelected(date)}
                  aria-label={date}
                  className={`relative aspect-square rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 ${
                    isSelected
                      ? "bg-primary text-white shadow-sm"
                      : record
                        ? record.shift === "morning"
                          ? "bg-amber-500/10"
                          : "bg-indigo-500/10"
                        : "hover:bg-border/40"
                  } ${isToday && !isSelected ? "ring-2 ring-primary/50" : ""}`}
                >
                  <span className="text-sm font-black leading-none">{day}</span>
                  <span className="text-[10px] leading-none h-3">
                    {record ? (record.shift === "morning" ? "☀️" : "🌙") : ""}
                    {record?.bonus ? "⭐" : ""}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] font-bold text-text-muted text-center">
            ☀️ وردية صباحية · 🌙 وردية مسائية · ⭐ مكافأة
          </p>
        </div>

        {/* Selected day editor */}
        {selected && (
          <div className="bg-surface border border-border rounded-2xl p-3.5 space-y-3">
            <p className="font-black text-sm">{selectedLabel}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "morning", label: "☀️ وردية صباحية" },
                  { id: "evening", label: "🌙 وردية مسائية" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    void save(selected, opt.id, selectedRecord?.bonus ?? false)
                  }
                  className={`py-2.5 rounded-xl text-sm font-black transition-all active:scale-[0.98] ${
                    selectedRecord?.shift === opt.id
                      ? opt.id === "morning"
                        ? "bg-amber-500 text-white shadow-sm"
                        : "bg-indigo-500 text-white shadow-sm"
                      : "bg-border/40 text-text-muted"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={!selectedRecord}
                onClick={() =>
                  selectedRecord &&
                  void save(selected, selectedRecord.shift, !selectedRecord.bonus)
                }
                className={`flex-1 py-2.5 rounded-xl text-sm font-black transition-all active:scale-[0.98] disabled:opacity-40 ${
                  selectedRecord?.bonus
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/40"
                    : "bg-border/40 text-text-muted"
                }`}
              >
                ⭐ {selectedRecord?.bonus ? "فيه مكافأة" : "مفيش مكافأة"}
              </button>
              {selectedRecord && (
                <button
                  type="button"
                  onClick={() => void remove(selected)}
                  className="px-4 py-2.5 rounded-xl text-sm font-bold text-rose-500 bg-rose-500/10 active:scale-[0.98] transition-transform"
                >
                  حذف الحضور
                </button>
              )}
            </div>
            {!selectedRecord && (
              <p className="text-[11px] text-text-muted">
                اختر الوردية الأول عشان اليوم يتسجل حضور، وبعدها فعّل المكافأة لو فيه.
              </p>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
