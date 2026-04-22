// app/settings/page.tsx

"use client";

import { useSyncExternalStore, useState, useEffect } from "react";
import { useTheme } from "@/components/ThemeProvider";
import type { ThemePreference } from "@/components/ThemeProvider";
import AppShell from "@/components/layout/AppShell";
import { DB_NAME } from "@/lib/db";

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
          <Row
            label="الإشعارات الفورية"
            sublabel="قريبًا — ستُستخدم للتذكيرات والمهام"
            right={
              <span className="text-xs font-medium bg-border text-text-muted px-2.5 py-1 rounded-full">
                قريبًا
              </span>
            }
          />
        </Section>

        {/* ── About ── */}
        <Section title="حول التطبيق">
          <Row
            label="Life Core"
            sublabel="نظام شخصي لتنظيم الحياة — أفكار، أشخاص، روابط، ومهام"
          />
          <Row
            label="الإصدار"
            right={
              <span className="text-xs text-text-muted font-mono">
                0.1.0
              </span>
            }
          />
          <Row
            label="المنصة"
            right={
              <span className="text-xs text-text-muted">
                Next.js 16 · React 19 · PWA
              </span>
            }
          />
          <Row
            label="التخزين المحلي"
            right={
              <span className="text-xs text-text-muted">
                IndexedDB · Zustand
              </span>
            }
          />
          <Row
            label="الخط"
            right={
              <span className="text-xs text-text-muted">
                Cairo — Google Fonts
              </span>
            }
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
          <Row
            label="Service Worker"
            sublabel="يُخزّن الأصول ويتعامل مع الوضع غير المتصل"
            right={<ChevronLeft />}
          />
        </Section>

        {/* bottom breathing room */}
        <div className="h-4" />
      </div>
    </AppShell>
  );
}
