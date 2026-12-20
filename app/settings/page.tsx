// app/settings/page.tsx

"use client";

import { useSyncExternalStore, useState, useEffect, useRef, useCallback } from "react";
import { useTheme } from "@/components/ThemeProvider";
import type { ThemePreference } from "@/components/ThemeProvider";
import AppShell from "@/components/layout/AppShell";
import { DB_NAME } from "@/lib/db";
import { useSettingsStore } from "@/features/settings/store/settings.store";

// ─── Hydration guard ─────────────────────────────────────────────────────────

function useIsMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

// ─── Section wrapper ─────────────────────────────────────────────────────────

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <h2 className="text-xs font-bold text-text-muted uppercase tracking-widest px-1">
        {title}
      </h2>
      <div className="bg-surface border border-border rounded-2xl overflow-hidden divide-y divide-border">
        {children}
      </div>
    </div>
  );
}

// ─── Row ─────────────────────────────────────────────────────────────────────

function Row({
  label,
  sublabel,
  right,
  onClick,
  danger,
}: {
  label: string;
  sublabel?: string;
  right?: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      className={`w-full flex items-center justify-between gap-3 px-4 py-3.5 text-start transition-colors
        ${onClick ? "active:bg-border/40 hover:bg-border/20" : ""}
        ${danger ? "text-red-500" : ""}
      `}
    >
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-medium ${danger ? "text-red-500" : "text-text"}`}>
          {label}
        </p>
        {sublabel && (
          <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
            {sublabel}
          </p>
        )}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </Tag>
  );
}

// ─── Theme Selector ───────────────────────────────────────────────────────────

const THEME_OPTIONS: {
  value: ThemePreference;
  label: string;
  sublabel: string;
  icon: string;
}[] = [
  {
    value: "light",
    label: "فاتح",
    sublabel: "دائمًا الوضع الفاتح",
    icon: "☀️",
  },
  {
    value: "dark",
    label: "داكن",
    sublabel: "دائمًا الوضع الداكن",
    icon: "🌙",
  },
  {
    value: "system",
    label: "تلقائي",
    sublabel: "يتبع إعداد الجهاز",
    icon: "⚙️",
  },
];

function ThemeSelector() {
  const { preference, setPreference } = useTheme();
  const isMounted = useIsMounted();

  // Render static skeleton during SSR / before hydration
  if (!isMounted) {
    return (
      <>
        {THEME_OPTIONS.map((opt) => (
          <Row key={opt.value} label={`${opt.icon} ${opt.label}`} sublabel={opt.sublabel} />
        ))}
      </>
    );
  }

  return (
    <>
      {THEME_OPTIONS.map((opt) => {
        const isActive = preference === opt.value;
        return (
          <Row
            key={opt.value}
            label={`${opt.icon} ${opt.label}`}
            sublabel={opt.sublabel}
            onClick={() => setPreference(opt.value)}
            right={
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                  isActive
                    ? "border-primary bg-primary"
                    : "border-border bg-transparent"
                }`}
                aria-hidden="true"
              >
                {isActive && (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="10"
                    height="10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="white"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </span>
            }
          />
        );
      })}
    </>
  );
}

// ─── Clear All Data ───────────────────────────────────────────────────────────

type ClearState = "idle" | "confirming" | "clearing" | "done";

function ClearDataRow() {
  const [state, setState] = useState<ClearState>("idle");

  const handlePress = async () => {
    if (state === "idle") {
      setState("confirming");
      return;
    }

    if (state === "confirming") {
      setState("clearing");
      try {
        // Close the shared DB connection first, then delete the database.
        // We import dbPromise here so we can await the handle before deleting.
        const { dbPromise } = await import("@/lib/db");
        const db = await dbPromise;
        db?.close();

        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.deleteDatabase(DB_NAME);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
          req.onblocked = () => resolve(); // still proceed
        });

        setState("done");

        // Reload after a short pause so the user sees the confirmation.
        setTimeout(() => {
          window.location.href = "/";
        }, 1500);
      } catch {
        setState("idle");
      }
      return;
    }
  };

  const handleCancel = () => setState("idle");

  if (state === "done") {
    return (
      <Row
        label="✅ تم مسح البيانات"
        sublabel="جارٍ إعادة التشغيل..."
      />
    );
  }

  if (state === "clearing") {
    return (
      <Row
        label="⏳ جارٍ المسح..."
        sublabel="يرجى الانتظار"
      />
    );
  }

  if (state === "confirming") {
    return (
      <div className="px-4 py-3.5 space-y-3">
        <p className="text-sm font-medium text-red-500">
          هل أنت متأكد؟ سيتم حذف كل الملاحظات والأشخاص والروابط نهائيًا.
        </p>
        <div className="flex gap-2">
          <button
            onClick={handlePress}
            className="flex-1 bg-red-500 text-white py-2.5 rounded-xl text-sm font-semibold active:scale-95 transition-transform"
          >
            نعم، احذف كل شيء
          </button>
          <button
            onClick={handleCancel}
            className="flex-1 bg-border text-text-muted py-2.5 rounded-xl text-sm font-semibold active:scale-95 transition-transform"
          >
            إلغاء
          </button>
        </div>
      </div>
    );
  }

  // idle
  return (
    <Row
      label="مسح جميع البيانات"
      sublabel="يحذف كل الملاحظات والأشخاص والروابط. لا يمكن التراجع."
      danger
      onClick={handlePress}
      right={
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
      }
    />
  );
}

// ─── Install Button ──────────────────────────────────────────────────────────

function InstallPWARow() {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    // Check if already installed
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setIsInstalled(true);
    }

    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    });

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  if (isInstalled) return null;
  if (!deferredPrompt) return null;

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
    }
  };

  return (
    <Row
      label="تثبيت التطبيق"
      sublabel="أضف التطبيق لشاشتك الرئيسية للوصول السريع ومظهر التطبيقات الأصلية"
      onClick={handleInstall}
      right={
        <span className="text-xs font-bold text-primary bg-primary/10 px-3.5 py-1.5 rounded-full">
          تثبيت
        </span>
      }
    />
  );
}

// ─── PWA Explanation ──────────────────────────────────────────────────────────

function PWAExplanationRow() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Row
        label="كيف يعمل التطبيق؟"
        sublabel="معلومات عن تقنية PWA والعمل بدون إنترنت"
        onClick={() => setIsOpen(!isOpen)}
        right={
          <div
            className="transition-transform duration-200"
            style={{ transform: isOpen ? "rotate(-90deg)" : "rotate(0deg)" }}
          >
            <ChevronLeft />
          </div>
        }
      />
      {isOpen && (
        <div className="px-4 py-4 bg-bg/50 border-t border-border/10 space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">
            هذا التطبيق يعمل عبر تقنية <strong>PWA</strong> — مما يعني أنه يُحفظ في متصفحك ويعمل بدون إنترنت كأنه تطبيق مثبّت.
          </p>
          <div className="space-y-3">
            <div className="flex gap-3">
              <span className="shrink-0 text-sm">🌐</span>
              <p className="text-xs text-text-muted leading-relaxed">
                <strong>أول تشغيل:</strong> تحتاج إلى اتصال بالإنترنت لتحميل التطبيق لأول مرة.
              </p>
            </div>
            <div className="flex gap-3">
              <span className="shrink-0 text-sm">💾</span>
              <p className="text-xs text-text-muted leading-relaxed">
                <strong>التشغيل اللاحق:</strong> الصفحات تُحمَّل فوراً من الذاكرة المحلية، حتى بدون إنترنت.
              </p>
            </div>
            <div className="flex gap-3">
              <span className="shrink-0 text-sm">⚡</span>
              <p className="text-xs text-text-muted leading-relaxed">
                <strong>تحديث جديد:</strong> إذا صدر إصدار جديد، يعمل التطبيق في الخلفية على تنزيله. أغلق التطبيق وأعد فتحه لتطبيق التحديث.
              </p>
            </div>
            <div className="flex gap-3">
              <span className="shrink-0 text-sm">🚫</span>
              <p className="text-xs text-text-muted leading-relaxed">
                <strong>صفحة غير مزارة:</strong> إذا حاولت فتح صفحة لم تزرها من قبل وأنت غير متصل، ستظهر لك صفحة "غير متصل".
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ─── Chevron icon ─────────────────────────────────────────────────────────────

function ChevronLeft() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-text-muted"
      aria-hidden="true"
    >
      {/* In RTL this points left — visually it's the "forward" direction */}
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function RemindersSection() {
  const { settings, loadSettings, updateSetting } = useSettingsStore();
  const isMounted = useIsMounted();

  useEffect(() => {
    if (isMounted) loadSettings();
  }, [isMounted, loadSettings]);

  if (!isMounted) return null;

  return (
    <Section title="التذكيرات">
      <div className="px-4 py-4 space-y-6">
        {/* Birthday Reminders */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">نطاق التذكير بأعياد الميلاد</p>
            <span className="text-xs font-bold text-primary bg-primary/10 px-2 py-1 rounded-lg">
              {settings.birthdayReminderDays} يوم
            </span>
          </div>
          <input
            type="range"
            min="1"
            max="365"
            value={settings.birthdayReminderDays || 30}
            onChange={(e) =>
              updateSetting("birthdayReminderDays", parseInt(e.target.value))
            }
            className="w-full h-1.5 bg-border rounded-lg appearance-none cursor-pointer accent-primary"
          />
          <p className="text-[10px] text-text-muted leading-relaxed">
            سيتم عرض أعياد ميلاد الأشخاص في الصفحة الرئيسية إذا كانت خلال هذه الفترة.
          </p>
        </div>

        {/* Event Reminders */}
        <div className="space-y-4 pt-4 border-t border-border/50">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">نطاق التذكير بالأحداث القادمة</p>
            <span className="text-xs font-bold text-amber-500 bg-amber-500/10 px-2 py-1 rounded-lg">
              {settings.eventReminderDays || 30} يوم
            </span>
          </div>
          <input
            type="range"
            min="1"
            max="365"
            value={settings.eventReminderDays || 30}
            onChange={(e) =>
              updateSetting("eventReminderDays", parseInt(e.target.value))
            }
            className="w-full h-1.5 bg-border rounded-lg appearance-none cursor-pointer accent-amber-500"
          />
          <p className="text-[10px] text-text-muted leading-relaxed">
            سيتم عرض المواعيد والأحداث القادمة المتعلقة بالأشخاص إذا كانت خلال هذه الفترة.
          </p>
        </div>
      </div>
    </Section>
  );
}

function CategoryManagementSection() {
  const { settings, updateCategoryLabel, updateCategoryIcon } = useSettingsStore();
  const [activeTab, setActiveTab] = useState<'people' | 'links'>('people');

  return (
    <Section title="إدارة التصنيفات">
      <div className="p-1 flex bg-bg/50 border-b border-border">
        <button
          onClick={() => setActiveTab('people')}
          className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${
            activeTab === 'people' ? 'bg-surface shadow-sm text-primary' : 'text-text-muted opacity-60'
          }`}
        >
          أيقونات الأشخاص
        </button>
        <button
          onClick={() => setActiveTab('links')}
          className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${
            activeTab === 'links' ? 'bg-surface shadow-sm text-primary' : 'text-text-muted opacity-60'
          }`}
        >
          أيقونات الروابط
        </button>
      </div>

      <div className="divide-y divide-border/50 max-h-72 overflow-y-auto">
        {Object.entries(
          activeTab === 'people' ? settings.relationsMap : settings.linkCategoriesMap
        ).map(([key, info]) => (
          <div key={key} className="flex items-center gap-3 p-3">
            <input
              type="text"
              value={info.icon}
              onChange={(e) =>
                activeTab === 'people'
                  ? updateCategoryIcon('relationsMap', key, e.target.value)
                  : updateCategoryIcon('linkCategoriesMap', key, e.target.value)
              }
              className="w-10 h-10 bg-bg border border-border rounded-xl text-center text-xl outline-none focus:border-primary"
            />
            <input
              type="text"
              value={info.label}
              onChange={(e) =>
                activeTab === 'people'
                  ? updateCategoryLabel('relationsMap', key, e.target.value)
                  : updateCategoryLabel('linkCategoriesMap', key, e.target.value)
              }
              className="flex-1 bg-bg border border-border rounded-xl px-3 py-2 text-sm outline-none focus:border-primary font-medium"
            />
          </div>
        ))}
      </div>
      <div className="p-2 bg-primary/5">
        <p className="text-[10px] text-primary/70 text-center font-medium">
          سيتم تحديث المسميات والأيقونات في جميع أجزاء التطبيق فوراً.
        </p>
      </div>
    </Section>
  );
}

// ─── Backup & Restore ─────────────────────────────────────────────────────────

type BackupState = 'idle' | 'exporting' | 'importing' | 'success' | 'error';

function BackupSection() {
  const [state, setState] = useState<BackupState>('idle');
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const lastBackupRaw = useSyncExternalStore(
    (onChange) => {
      window.addEventListener('last-backup', onChange);
      return () => window.removeEventListener('last-backup', onChange);
    },
    () => {
      try {
        return localStorage.getItem('last_backup_at');
      } catch {
        return null;
      }
    },
    () => null
  );
  const lastBackupDays = lastBackupRaw
    ? Math.floor((Date.now() - new Date(lastBackupRaw).getTime()) / 86400000)
    : null;
  const backupStale = lastBackupDays === null || lastBackupDays >= 7;

  const handleExport = async () => {
    setState('exporting');
    try {
      const { exportBackup, LAST_BACKUP_KEY } = await import('@/lib/backup');
      const payload = await exportBackup();
      const json = JSON.stringify(payload, null, 2);
      const date = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD
      const fileName = `life-core-backup-${date}.json`;
      const file = new File([json], fileName, { type: 'application/json' });
      // Share sheet first (send it to Drive/WhatsApp/yourself), download
      // as fallback where sharing files is unavailable.
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'نسخة LifeCore الاحتياطية' });
      } else {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
      }
      try {
        localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
        window.dispatchEvent(new Event('last-backup'));
      } catch {
        // ignore
      }
      setState('success');
      setMessage(
        payload.financeIncluded
          ? 'تم تصدير نسخة شاملة (محلي + مالية وموردين) بنجاح!'
          : 'تم تصدير البيانات المحلية فقط — المالية لم تُضمَّن (غير متصل أو غير مسجل).'
      );
      setTimeout(() => setState('idle'), 5000);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setState('idle');
        return;
      }
      setState('error');
      setMessage('حدث خطأ أثناء التصدير');
      setTimeout(() => setState('idle'), 3000);
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setState('importing');
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const payload = JSON.parse(ev.target?.result as string);
        const { importBackup } = await import('@/lib/backup');
        await importBackup(payload);
        setState('success');
        setMessage(payload.finance ? 'تمت استعادة بيانات الهاتف. جزء المالية في الملف نسخة أمان للاسترجاع اليدوي ولا يُستعاد تلقائيًا. جاري إعادة التشغيل...' : 'تمت استعادة البيانات بنجاح! جاري إعادة التشغيل...');
        setTimeout(() => { window.location.href = '/'; }, 2000);
      } catch (err) {
        setState('error');
        setMessage('فشل قراءة الملف — تأكد أنه ملف نسخة احتياطية صحيح');
        setTimeout(() => setState('idle'), 4000);
      }
    };
    reader.readAsText(file);
    // Reset input so same file can be re-selected
    e.target.value = '';
  };

  return (
    <Section title="النسخة الاحتياطية">
      {/* Status banner */}
      {(state === 'success' || state === 'error') && (
        <div className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 ${
          state === 'success' ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
        }`}>
          <span>{state === 'success' ? '✅' : '⚠️'}</span>
          {message}
        </div>
      )}

      <div className={`px-4 py-2.5 text-xs font-semibold ${backupStale ? 'bg-amber-500/10 text-amber-600' : 'text-text-muted'}`}>
        {lastBackupDays === null
          ? '⚠️ لم تعمل نسخة احتياطية من قبل — بياناتك المحلية على هذا الهاتف فقط.'
          : lastBackupDays === 0
            ? '✅ آخر نسخة احتياطية: اليوم.'
            : backupStale
              ? `⚠️ آخر نسخة احتياطية من ${lastBackupDays} يوم — اعمل واحدة جديدة.`
              : `✅ آخر نسخة احتياطية من ${lastBackupDays} يوم.`}
      </div>

      {/* Export */}
      <Row
        label="تصدير البيانات"
        sublabel="ملف واحد شامل: بيانات الهاتف + المالية والموردين — شاركه واحفظه بره الهاتف"
        onClick={state === 'idle' ? handleExport : undefined}
        right={
          state === 'exporting' ? (
            <span className="text-xs text-text-muted animate-pulse">جاري...</span>
          ) : (
            <span className="text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded-full">
              ⬇️ تنزيل
            </span>
          )
        }
      />

      {/* Import */}
      <div>
        <input
          ref={fileRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={handleImport}
        />
        <Row
          label="استيراد البيانات"
          sublabel="استعادة من ملف نسخة احتياطية — سيتم استبدال البيانات الحالية بالكامل"
          onClick={state === 'idle' ? () => fileRef.current?.click() : undefined}
          right={
            state === 'importing' ? (
              <span className="text-xs text-text-muted animate-pulse">جاري...</span>
            ) : (
              <span className="text-xs font-bold text-amber-500 bg-amber-500/10 px-3 py-1.5 rounded-full">
                ⬆️ رفع
              </span>
            )
          }
        />
      </div>
    </Section>
  );
}

// ─── Notifications ──────────────────────────────────────────────────────────

function NotificationsRow() {
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const isMounted = useIsMounted();

  // Check current subscription status on mount
  const refresh = useCallback(async () => {
    const { checkSubscription } = await import("@/lib/enableNotifications");
    const active = await checkSubscription();
    setIsSubscribed(active);
  }, []);

  useEffect(() => {
    if (isMounted) refresh();
  }, [isMounted, refresh]);

  if (!isMounted) return null;

  const handleToggle = async () => {
    setLoading(true);
    try {
      if (isSubscribed) {
        const { disableNotifications } = await import("@/lib/enableNotifications");
        await disableNotifications();
      } else {
        const { enableNotifications } = await import("@/lib/enableNotifications");
        await enableNotifications();
      }
      await refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Row
      label={isSubscribed ? "🔔 الإشعارات مفعّلة" : "🔕 الإشعارات معطّلة"}
      sublabel={
        isSubscribed
          ? "ستصلك التذكيرات والتنبيهات حتى وأنت خارج التطبيق"
          : "فعّل الإشعارات لتلقّي التذكيرات والتنبيهات"
      }
      onClick={loading ? undefined : handleToggle}
      right={
        loading ? (
          <span className="w-4 h-4 rounded-full border-2 border-text-muted/30 border-t-text-muted animate-spin block" />
        ) : (
          <span
            className={`text-xs font-bold px-3 py-1.5 rounded-full transition-colors ${
              isSubscribed
                ? "bg-green-500/10 text-green-500"
                : "bg-primary/10 text-primary"
            }`}
          >
            {isSubscribed ? "إلغاء" : "تفعيل"}
          </span>
        )
      }
    />
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  return (
    <AppShell>
      <div className="p-4 space-y-6 max-w-lg mx-auto">
        {/* Page header */}
        <div className="pt-1">
          <h1 className="text-xl font-bold">الإعدادات</h1>
        </div>

        {/* ── Appearance ── */}
        <Section title="المظهر">
          <ThemeSelector />
        </Section>

        {/* ── Reminders ── */}
        <RemindersSection />

        {/* ── Customization ── */}
        <CategoryManagementSection />

        {/* ── Backup ── */}
        <BackupSection />

        {/* ── Data ── */}
        <Section title="البيانات">
          <Row
            label="التخزين"
            sublabel="جميع البيانات محفوظة محليًا على هذا الجهاز فقط"
            right={
              <span className="text-xs font-medium bg-border text-text-muted px-2.5 py-1 rounded-full">
                IndexedDB
              </span>
            }
          />
          <ClearDataRow />
        </Section>

        {/* ── Notifications ── */}
        <Section title="الإشعارات">
          <NotificationsRow />
        </Section>

        {/* ── About ── */}
        <Section title="حول التطبيق">
          <Row
            label="Life Core"
            sublabel="نظام شخصي لتنظيم الحياة — أفكار، أشخاص، روابط، ومهام"
          />
          <Row
            label="إصدار التطبيق"
            right={<span className="text-xs text-text-muted">1.0.3</span>}
          />
          <Row
            label="الخصوصية والأمان"
            sublabel="بياناتك مشفرة ومحفوظة محلياً على جهازك فقط. لا نقوم برفع أي بيانات للسيرفر."
            right={<span className="text-primary">🛡️</span>}
          />
          <Row
            label="المطور"
            sublabel="أشرف الجزيري — صُنع بكل حب لدعم الإنتاجية الشخصية"
          />
        </Section>

        {/* ── PWA ── */}
        <Section title="تطبيق الويب">
          <InstallPWARow />
          <Row
            label="العمل بدون إنترنت"
            sublabel="الصفحات والبيانات متاحة دون اتصال بالإنترنت"
            right={
              <span className="text-xs font-medium text-green-500 bg-green-500/10 px-2.5 py-1 rounded-full">
                مفعّل
              </span>
            }
          />
          <PWAExplanationRow />
        </Section>

        {/* bottom breathing room */}
        <div className="h-4" />
      </div>
    </AppShell>
  );
}
