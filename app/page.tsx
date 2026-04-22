// app/page.tsx

import AppShell from '@/components/layout/AppShell';

export default function HomePage() {
  return (
    <AppShell>
      <div className="p-4 space-y-4">

        {/* Header */}
        <div>
          <h1 className="text-xl font-bold">مرحبًا</h1>
          <p className="text-sm text-text-muted">
            اليوم: {new Date().toLocaleDateString('ar-EG')}
          </p>
        </div>

        {/* Today Card */}
        <div className="bg-surface p-4 rounded-2xl">
          <h2 className="font-semibold mb-2">📅 اليوم</h2>
          <p className="text-sm text-text-muted">
            لا يوجد تذكيرات حالياً
          </p>
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-3 gap-2">
          <button className="bg-surface p-3 rounded-xl text-sm">
            ➕ ملاحظة
          </button>
          <button className="bg-surface p-3 rounded-xl text-sm">
            👤 شخص
          </button>
          <button className="bg-surface p-3 rounded-xl text-sm">
            🔗 رابط
          </button>
        </div>

        {/* Insights */}
        <div className="bg-surface p-4 rounded-2xl">
          <h2 className="font-semibold mb-2">💡 تلميحات</h2>
          <p className="text-sm text-text-muted">
            ستظهر هنا اقتراحات ذكية لاحقًا
          </p>
        </div>

      </div>
    </AppShell>
  );
}