// app/page.tsx

import AppShell from "@/components/layout/AppShell";
import ThemeToggle from "@/components/ThemeToggle";

export default function HomePage() {
  return (
    <AppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between pt-1">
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
          <ThemeToggle />
        </div>

        {/* Today Card */}
        <div className="bg-surface border border-border p-4 rounded-2xl">
          <h2 className="font-semibold mb-2">📅 اليوم</h2>
          <p className="text-sm text-text-muted">لا توجد تذكيرات حالياً</p>
        </div>

        {/* Quick Actions */}
        <div>
          <h2 className="font-semibold mb-2 px-1">⚡ إضافة سريعة</h2>
          <div className="grid grid-cols-3 gap-2">
            <a
              href="/notes"
              className="bg-surface border border-border p-3 rounded-xl text-sm text-center active:scale-95 transition-transform"
            >
              📝 ملاحظة
            </a>
            <a
              href="/people"
              className="bg-surface border border-border p-3 rounded-xl text-sm text-center active:scale-95 transition-transform"
            >
              👤 شخص
            </a>
            <a
              href="/links"
              className="bg-surface border border-border p-3 rounded-xl text-sm text-center active:scale-95 transition-transform"
            >
              🔗 رابط
            </a>
          </div>
        </div>

        {/* Insights */}
        <div className="bg-surface border border-border p-4 rounded-2xl">
          <h2 className="font-semibold mb-2">💡 تلميحات</h2>
          <p className="text-sm text-text-muted">
            ستظهر هنا اقتراحات ذكية لاحقًا
          </p>
        </div>
      </div>
    </AppShell>
  );
}
