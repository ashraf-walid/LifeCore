"use client";

import { useEffect } from "react";
import AppShell from "@/components/layout/AppShell";
import { usePeopleStore } from "@/features/people/store/people.store";
import { useSettingsStore } from "@/features/settings/store/settings.store";
import { usePeopleEventsStore } from "@/features/people/store/people-events.store";
import { useMissionsStore } from "@/features/missions/store/missions.store";
import Link from "next/link";

export default function HomePage() {
  const { people, loadPeople } = usePeopleStore();
  const { settings, loadSettings } = useSettingsStore();
  const { upcomingEvents, loadUpcomingEvents } = usePeopleEventsStore();
  const { missions, loadMissions } = useMissionsStore();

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
        <div className="pt-1">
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

        {/* Today Card */}
        <div className="bg-surface border border-border p-4 rounded-2xl">
          <h2 className="font-semibold mb-2">📅 اليوم</h2>
          {upcomingBirthdays.some((p) => p.daysUntil === 0) ? (
            <p className="text-sm text-primary font-medium">
              يوجد أعياد ميلاد اليوم! 🎉
            </p>
          ) : (
            <p className="text-sm text-text-muted">لا توجد تذكيرات حالياً</p>
          )}
        </div>

        {/* Quick Actions — every section except the three already in the bottom nav */}
        <div>
          <h2 className="font-semibold mb-2 px-1">⚡ إضافة سريعة</h2>
          <div className="grid grid-cols-3 gap-1.5">
            <Link
              href="/missions"
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              🎯 المهام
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
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              🔗 الروابط
            </Link>
            <Link
              href="/settings"
              className="bg-surface border border-border px-2 py-2 rounded-xl text-xs leading-tight text-center active:scale-95 transition-transform font-bold"
            >
              ⚙️ الإعدادات
            </Link>
          </div>
        </div>

        {/* Insights */}
        <div className="bg-surface border border-border p-4 rounded-2xl">
          <h2 className="font-semibold mb-2">💡 تلميحات ذكية</h2>
          {(() => {
            // Find an uncompleted mission older than 3 days
            const now = Date.now();
            const oldMissions = missions
              .filter((m) => !m.completedAt)
              .map((m) => ({
                ...m,
                daysOld: Math.floor((now - m.createdAt) / (1000 * 60 * 60 * 24)),
              }))
              .filter((m) => m.daysOld >= 1)
              .sort((a, b) => b.daysOld - a.daysOld); // oldest first

            const oldest = oldMissions[0];

            if (oldest) {
              return (
                <div className="space-y-2">
                  <p className="text-sm text-text-muted leading-relaxed">
                    لقد قمت بإنشاء مهمة <strong className="text-text">"{oldest.title}"</strong> منذ{" "}
                    <span className="text-primary font-bold">{oldest.daysOld} أيام</span> ولم تنجزها بعد.
                  </p>
                  <Link href="/missions" className="inline-block mt-1 text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded-lg active:scale-95 transition-transform">
                    إدارة المهام ←
                  </Link>
                </div>
              );
            }

            return (
              <p className="text-sm text-text-muted">
                ليس لديك مهام متأخرة! استمر في تنظيم يومك 🚀
              </p>
            );
          })()}
        </div>
      </div>
    </AppShell>
  );
}
