"use client";

import { useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import { usePeopleStore } from "@/features/people/store/people.store";
import { useSettingsStore } from "@/features/settings/store/settings.store";
import { usePeopleEventsStore } from "@/features/people/store/people-events.store";
import { useMissionsStore } from "@/features/missions/store/missions.store";
import { useDues } from "@/features/finance/hooks/useDues";
import SearchSheet from "@/components/SearchSheet";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function HomePage() {
  const router = useRouter();

  // Warm the offline cache: prefetch every section while idle on home, so
  // each one opens instantly and works without internet afterwards.
  useEffect(() => {
    const sections = [
      "/adhkar",
      "/missions",
      "/notes",
      "/suppliers",
      "/links",
      "/attendance",
      "/settings",
      "/finance",
      "/people",
    ];
    // Ask the browser to keep our local data (IndexedDB) from being
    // evicted under storage pressure.
    void navigator.storage?.persist?.().catch(() => false);
    const warm = () => sections.forEach((path) => router.prefetch(path));
    const timer = window.setTimeout(warm, 2000);
    return () => window.clearTimeout(timer);
  }, [router]);
  const { people, loadPeople } = usePeopleStore();
  const { settings, loadSettings } = useSettingsStore();
  const { upcomingEvents, loadUpcomingEvents } = usePeopleEventsStore();
  const { missions, loadMissions } = useMissionsStore();

  // Installment dues summary for the home strip — the full list lives
  // in the finance page; here only "is there anything needing me?".
  // Persistent version-gated cache: instant, refetched only on change.
  const dues = useDues(true);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const overdueDues = dues.filter((d) => d.state === "overdue").length;
  const duesTotal = dues.reduce((sum, d) => sum + (d.balance || 0), 0);

  // Ongoing (unfinished) missions — shown as a red badge on the "المهام" tile.
  const pendingMissionsCount = missions.filter((m) => !m.completedAt).length;

  // Links-page badge: appears when the page has not been opened for
  // 20 hours (last visit in IndexedDB); opening it resets the clock.
  const [showLinksBadge, setShowLinksBadge] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const { getLinksPageLastOpenedAt, LINKS_PAGE_BADGE_AFTER_MS } =
          await import("@/features/links/db/links.repo");
        const last = await getLinksPageLastOpenedAt();
        if (!cancelled) {
          setShowLinksBadge(last === null || Date.now() - last >= LINKS_PAGE_BADGE_AFTER_MS);
        }
      } catch {
        // silent — no badge
      }
    };
    void check();
    const timer = window.setInterval(check, 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Adhkar badge: red dot when the current period's adhkar (morning from
  // Fajr, evening from Asr — Damietta) have not been opened yet.
  const [showAdhkarBadge, setShowAdhkarBadge] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const [{ currentAdhkarPeriod }, { wasAdhkarOpened }] = await Promise.all([
          import("@/features/adhkar/prayerTimes"),
          import("@/features/adhkar/adhkar.repo"),
        ]);
        const { period, dateKey } = currentAdhkarPeriod();
        const opened = await wasAdhkarOpened(dateKey, period);
        if (!cancelled) setShowAdhkarBadge(!opened);
      } catch {
        // silent — no badge
      }
    };
    void check();
    const timer = window.setInterval(check, 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // The single oldest unfinished mission (1+ days old), if any.
  const [nowMs] = useState(() => Date.now());
  const staleMission = missions
    .filter((m) => !m.completedAt)
    .map((m) => ({ ...m, daysOld: Math.floor((nowMs - m.createdAt) / 86400000) }))
    .filter((m) => m.daysOld >= 1)
    .sort((a, b) => b.daysOld - a.daysOld)[0];

  useEffect(() => {
    loadPeople();
    loadSettings();
    loadMissions();
    loadUpcomingEvents(settings.eventReminderDays);
  }, [loadPeople, loadSettings, loadMissions, loadUpcomingEvents, settings.eventReminderDays]);

  const upcomingBirthdays = people
    .filter((p) => p.birthDate)
    .map((p) => {
      const now = new Date();
      const birth = new Date(p.birthDate!);
      const next = new Date(now.getFullYear(), birth.getMonth(), birth.getDate());
      if (next < now) next.setFullYear(now.getFullYear() + 1);
      const diff = Math.ceil((next.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return { ...p, daysUntil: diff };
    })
    .filter((p) => p.daysUntil <= settings.birthdayReminderDays)
    .sort((a, b) => a.daysUntil - b.daysUntil);

  return (
    <AppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto">
        {/* Header */}
        <div className="pt-1 flex items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">مرحبًا 👋</h1>
            <p className="text-sm text-text-muted">
              {new Date().toLocaleDateString("ar-EG", {
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            aria-label="بحث"
            title="بحث"
            className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl bg-surface border border-border text-text-muted hover:text-primary hover:border-primary/40 active:scale-95 transition-all text-lg"
          >
            🔍
          </button>
        </div>
        <SearchSheet isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />

        {/* Upcoming Person Events */}
        {upcomingEvents.length > 0 && (
          <div className="bg-amber-500/5 border border-amber-400/30 p-4 rounded-2xl">
            <h2 className="font-semibold mb-3 flex items-center gap-2">
              <span>📌</span>
              <span>مواعيد قادمة</span>
            </h2>
            <div className="space-y-2">
              {upcomingEvents.map((event) => {
                const daysDiff = Math.ceil(
                  (new Date(event.date + "T00:00:00").getTime() - new Date().setHours(0,0,0,0)) / 86400000
                );
                return (
                  <Link
                    key={event.id}
                    href={`/people/${event.personId}`}
                    className="flex items-center justify-between bg-surface border border-border/50 p-3 rounded-xl active:scale-[0.98] transition-transform"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-lg">{event.icon || "📋"}</span>
                      <div>
                        <p className="text-sm font-bold">{event.title}</p>
                        <p className="text-[11px] text-text-muted">
                          {new Date(event.date + "T00:00:00").toLocaleDateString("ar-EG", {
                            day: "numeric", month: "short"
                          })}
                        </p>
                      </div>
                    </div>
                    <p className="text-[10px] font-bold text-amber-500">
                      {daysDiff === 0 ? "اليوم 📌" : daysDiff === 1 ? "غداً" : `بعد ${daysDiff} يوم`}
                    </p>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Birthdays Section */}
        {upcomingBirthdays.length > 0 && (
          <div className="bg-primary/5 border border-primary/20 p-4 rounded-2xl">
            <h2 className="font-semibold mb-3 flex items-center gap-2">
              <span>🎂</span>
              <span>أعياد ميلاد قادمة</span>
            </h2>
            <div className="space-y-2">
              {upcomingBirthdays.map((person) => (
                <Link
                  key={person.id}
                  href="/people"
                  className="flex items-center justify-between bg-surface border border-border/50 p-3 rounded-xl active:scale-[0.98] transition-transform"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-lg">👤</span>
                    <div>
                      <p className="text-sm font-bold">{person.name}</p>
                      <p className="text-[11px] text-text-muted">
                        {new Date(person.birthDate!).toLocaleDateString("ar-EG", {
                          day: "numeric",
                          month: "long",
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold text-primary">
                      {person.daysUntil === 0
                        ? "اليوم 🎉"
                        : person.daysUntil === 1
                        ? "غداً"
                        : `بعد ${person.daysUntil} يوم`}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Quick Actions — every section except the three already in the bottom nav */}
        <div>
          <h2 className="font-semibold mb-2 px-1">⚡ إضافة سريعة</h2>
          <div className="grid grid-cols-3 gap-1.5">
            <Link
              href="/adhkar"
              className="relative bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              📿 الأذكار
              {showAdhkarBadge && (
                <span
                  className="absolute -top-1.5 flex items-center justify-center w-5 h-5 rounded-full bg-rose-500 text-white text-[11px] font-black shadow-sm"
                  style={{ insetInlineEnd: "-6px" }}
                  aria-label="أذكار هذا الوقت لم تُفتح بعد"
                >
                  !
                </span>
              )}
            </Link>
            <Link
              href="/missions"
              className="relative bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              🎯 المهام
              {pendingMissionsCount > 0 && (
                <span
                  className="absolute -top-1.5 flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[11px] font-black shadow-sm"
                  style={{ insetInlineEnd: "-6px" }}
                  aria-label={`${pendingMissionsCount} مهمة مستمرة`}
                >
                  {pendingMissionsCount > 99 ? "99+" : pendingMissionsCount}
                </span>
              )}
            </Link>
            <Link
              href="/notes"
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              📝 الملاحظات
            </Link>
            <Link
              href="/suppliers"
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              🚚 الموردون
            </Link>
            <Link
              href="/links"
              className="relative bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              🔗 الروابط
              {showLinksBadge && (
                <span
                  className="absolute -top-1.5 flex items-center justify-center w-5 h-5 rounded-full bg-rose-500 text-white text-[11px] font-black shadow-sm"
                  style={{ insetInlineEnd: "-6px" }}
                  aria-label="لم تُفتح صفحة الروابط منذ 20 ساعة"
                >
                  !
                </span>
              )}
            </Link>
            <Link
              href="/attendance"
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              📅 الحضور
            </Link>
            <Link
              href="/settings"
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              ⚙️ الإعدادات
            </Link>
          </div>
        </div>

        {/* Dues strip — only when an installment needs attention */}
        {dues.length > 0 && (
          <Link
            href="/finance"
            className="flex items-center justify-between bg-rose-500/5 border border-rose-400/30 p-4 rounded-2xl active:scale-[0.98] transition-transform"
          >
            <div className="flex items-center gap-3">
              <span className="text-lg">🔔</span>
              <div>
                <p className="text-sm font-bold">مستحقات قريبة ومتأخرات</p>
                <p className="text-[11px] text-text-muted">
                  {overdueDues > 0 ? `${overdueDues} متأخر · ` : ""}
                  {dues.length} قسط يحتاج متابعة
                </p>
              </div>
            </div>
            <p className="text-sm font-black text-emerald-500">
              {Math.round(duesTotal).toLocaleString("ar-EG")} ج.م
            </p>
          </Link>
        )}

        {/* One stale-mission line — only when there is one */}
        {staleMission && (
          <Link
            href="/missions"
            className="flex items-center justify-between bg-surface border border-border p-3.5 rounded-2xl active:scale-[0.98] transition-transform"
          >
            <p className="text-sm text-text-muted">
              🎯 مهمة لم تُنجز منذ{" "}
              <span className="text-primary font-bold">{staleMission.daysOld} أيام</span>
              : <strong className="text-text">{staleMission.title}</strong>
            </p>
            <span className="text-text-muted text-xs opacity-50">›</span>
          </Link>
        )}
      </div>
    </AppShell>
  );
}
