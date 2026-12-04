// app/finance/page.tsx
"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import AppShell from "@/components/layout/AppShell";
import {
  TRANSACTION_TYPE_CONFIG,
  WALLET_TYPE_CONFIG,
  formatMoney,
  formatNumber,
  cairoCurrentMonthKey,
  formatMonthLabel,
} from "@/features/finance/utils";
import NewTransactionModal from "@/features/finance/components/NewTransactionModal";
import AddWalletModal from "@/features/finance/components/AddWalletModal";
import AddProductModal from "@/features/finance/components/AddProductModal";
import AddPersonModal from "@/features/finance/components/AddPersonModal";
import PersonDrawer from "@/features/finance/components/PersonDrawer";
import ProductDrawer from "@/features/finance/components/ProductDrawer";
import FinanceSettingsModal from "@/features/finance/components/FinanceSettingsModal";
import SensitiveDataUnlockModal from "@/features/finance/components/SensitiveDataUnlockModal";
import LoginModal from "@/features/finance/components/LoginModal";
import { useFinanceData, clearFinanceCache, readStoredScope, SCOPE_STORAGE_KEY, type ScopeFilter } from "@/features/finance/hooks/useFinanceData";
import ExpenseTotalCard, { type ExpenseListView } from "@/features/finance/components/ExpenseTotalCard";
import CategoryExpensesView from "@/features/finance/components/CategoryExpensesView";
import BackupButton from "@/features/finance/components/BackupButton";
import TappableMetric from "@/features/finance/components/TappableMetric";
import BreakdownSheet from "@/features/finance/components/BreakdownSheet";
import InsightsSheet from "@/features/finance/components/InsightsSheet";

type ActiveTab = "transactions" | "wallets" | "assets" | "debts";
type AuthStatus = "checking" | "authenticated" | "unauthenticated";

const TABS: { id: ActiveTab; label: string; icon: string }[] = [
  { id: "transactions", label: "المعاملات", icon: "🧾" },
  { id: "wallets", label: "المحافظ", icon: "💳" },
  { id: "assets", label: "الأصول", icon: "📦" },
  { id: "debts", label: "الديون", icon: "🤝" },
];

/** One row of GET /api/finance/dues — an installment needing attention. */
interface DueItem {
  personId: string;
  name: string;
  planAmount: number;
  state: "overdue" | "ok";
  overdueAmount: number;
  monthsBehind: number;
  nextDue: string | null;
  balance: number;
  daysUntilDue?: number;
}

type TxFilterId = "all" | "expense" | "income" | "trading" | "debts" | "transfer";

const TX_FILTERS: { id: TxFilterId; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "expense", label: "مصروفات" },
  { id: "income", label: "مداخيل" },
  { id: "trading", label: "بيع وشراء" },
  { id: "debts", label: "ديون" },
  { id: "transfer", label: "تحويلات" },
];

// The three chips always visible; everything else hides behind "المزيد".
const PRIMARY_BY_SCOPE: Record<ScopeFilter, TxFilterId[]> = {
  all: ["all", "expense", "income"],
  personal: ["all", "expense", "income"],
  business: ["all", "trading", "debts"],
};

const SCOPE_OPTIONS: { id: ScopeFilter; label: string }[] = [
  { id: "all", label: "الكل" },
  { id: "business", label: "تجارة" },
  { id: "personal", label: "شخصي" },
];

// How the expense filter renders: a plain list or a per-category breakdown.
const EXPENSE_MODES = [
  { id: "list", label: "قائمة" },
  { id: "categories", label: "حسب التصنيف" },
] as const;

// ── Sensitive-numbers unlock session ───────────────────────────────────────
// The reveal state lives in memory only; a sessionStorage timestamp keeps the
// numbers visible across reloads while the user stays active. Any reason to
// consider the user "away" (idle > 5 min, app hidden, logout, manual lock)
// re-locks the numbers and drops the timestamp.
const UNLOCK_KEY = "finance_unlock_at_v1";
const UNLOCK_IDLE_MS = 5 * 60 * 1000; // auto-relock after 5 minutes of inactivity
const UNLOCK_CHECK_MS = 15 * 1000; // poll for inactivity every 15 seconds
const UNLOCK_TOUCH_THROTTLE_MS = 5 * 1000; // write activity at most once per 5s

function readUnlockAt(): number | null {
  try {
    const raw = sessionStorage.getItem(UNLOCK_KEY);
    if (!raw) return null;
    const ts = Number(raw);
    return Number.isFinite(ts) ? ts : null;
  } catch {
    return null;
  }
}

function writeUnlockAt() {
  try {
    sessionStorage.setItem(UNLOCK_KEY, String(Date.now()));
  } catch {
    // storage disabled (private mode) — reveal still works for this session
  }
}

function clearUnlockAt() {
  try {
    sessionStorage.removeItem(UNLOCK_KEY);
  } catch {
    // ignore
  }
}

// ── Month browsing ─────────────────────────────────────────
// Month keys are "YYYY-MM" in Africa/Cairo — the same convention the summary
// API uses (resolveMonth), so the label on screen and the fetched figures can
// never disagree. The navigator itself lives inside BreakdownSheet, so the
// main screen stays uncluttered.
export default function FinancePage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [activeTab, setActiveTab] = useState<ActiveTab>("transactions");
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isPersonModalOpen, setIsPersonModalOpen] = useState(false);
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSensitiveRevealed, setIsSensitiveRevealed] = useState(false);
  const [isUnlockModalOpen, setIsUnlockModalOpen] = useState(false);
  const [isInsightsOpen, setIsInsightsOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [txFilter, setTxFilter] = useState("all");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [expenseMode, setExpenseMode] = useState<"list" | "categories">("list");
  const [scope, setScope] = useState<ScopeFilter>(() => readStoredScope());
  // Browsed month ("YYYY-MM" in Africa/Cairo). `null` = the current month, which
  // keeps the existing behaviour (and the un-parameterised summary request).
  // Recomputed on every render so it self-corrects after a month rollover
  // (midnight at the end of a month) without any timer.
  const todayMonth = cairoCurrentMonthKey();
  const [month, setMonth] = useState<string | null>(null);
  const [expenseView, setExpenseView] = useState<ExpenseListView | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<import("@/features/finance/client-types").ClientTransaction | null>(null);

  // Mirror of isSensitiveRevealed, readable synchronously from native event
  // handlers (a lock must take effect before the same click bubbles to window).
  const revealedRef = useRef(false);

  // Reveals the sensitive numbers and starts a fresh activity window.
  const revealSensitive = useCallback(() => {
    revealedRef.current = true;
    setIsSensitiveRevealed(true);
  }, []);

  // Re-locks the sensitive numbers and forgets the session timestamp.
  const lockSensitive = useCallback(() => {
    revealedRef.current = false;
    setIsSensitiveRevealed(false);
    setIsInsightsOpen(false);
    clearUnlockAt();
  }, []);

  // ── Persist the scope choice across sessions ───────────────
  useEffect(() => {
    try {
      localStorage.setItem(SCOPE_STORAGE_KEY, scope);
    } catch {
      // ignore (private mode / storage disabled)
    }
  }, [scope]);

  // ── Auth check on mount ────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/finance/session");
        setAuthStatus(res.status === 401 || res.status === 403 ? "unauthenticated" : "authenticated");
      } catch {
        setAuthStatus("unauthenticated");
      }
    })();
  }, []);

  // ── Restore the reveal state after a successful login ──────
  // Runs in an effect (never in the useState initializer) so the server-rendered
  // markup and the first client render stay identical — no hydration mismatch.
  useEffect(() => {
    if (authStatus !== "authenticated") return;
    void (async () => {
      const ts = readUnlockAt();
      if (ts && Date.now() - ts < UNLOCK_IDLE_MS) {
        revealSensitive();
      } else if (ts) {
        // Stale timestamp (idle too long / different session) — forget it.
        clearUnlockAt();
      }
    })();
  }, [authStatus, revealSensitive]);

  // ── While revealed: track activity, auto-relock on idle / hidden ──
  useEffect(() => {
    if (!isSensitiveRevealed) return;

    let lastTouch = 0;
    const markActive = () => {
      if (!revealedRef.current) return; // already locked — ignore trailing events
      const now = Date.now();
      if (now - lastTouch < UNLOCK_TOUCH_THROTTLE_MS) return;
      lastTouch = now;
      writeUnlockAt();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") lockSensitive();
    };

    const idleTimer = window.setInterval(() => {
      const ts = readUnlockAt();
      if (!ts || Date.now() - ts >= UNLOCK_IDLE_MS) lockSensitive();
    }, UNLOCK_CHECK_MS);

    window.addEventListener("touchstart", markActive, { passive: true });
    window.addEventListener("click", markActive, { passive: true });
    window.addEventListener("keydown", markActive);
    window.addEventListener("scroll", markActive, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);

    // Seed the timestamp as soon as the numbers are revealed.
    markActive();

    return () => {
      window.clearInterval(idleTimer);
      window.removeEventListener("touchstart", markActive);
      window.removeEventListener("click", markActive);
      window.removeEventListener("keydown", markActive);
      window.removeEventListener("scroll", markActive, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isSensitiveRevealed, lockSensitive]);

  const handleLogout = async () => {
    clearFinanceCache();
    lockSensitive();
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthStatus("unauthenticated");
  };

  // ── Finance data — from session cache or network ───────────
  const {
    summary, wallets, transactions, products, persons, categories,
    loading, refreshing, invalidate,
    loadMoreTransactions, txHasMore, txLoadingMore, txLoading,
  } = useFinanceData(authStatus === "authenticated", scope, month);

  // ── Installment dues (overdue + due within 3 days) ─────────
  // Fetched from /api/finance/dues whenever the persons list reloads — which
  // is exactly what invalidate() triggers after every mutation — so the
  // section always reflects the latest collections and payments.
  const [dues, setDues] = useState<DueItem[]>([]);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    void (async () => {
      try {
        const res = await fetch("/api/finance/dues");
        if (!res.ok) {
          setDues([]);
          return;
        }
        const data = await res.json();
        setDues(Array.isArray(data?.dues) ? data.dues : []);
      } catch {
        // silent — the section simply stays hidden
      }
    })();
  }, [authStatus, persons]);

  // The month the navigator shows. Everything month-scoped below (hero captions,
  // breakdown sheet) reads it, so the label and the figures always agree.
  const activeMonthKey = month ?? todayMonth;
  const isCurrentMonth = activeMonthKey === todayMonth;

  // Debt / obligation notes talk about the present state, so they only make
  // sense for the current month. The sheet is reached through a small 💡
  // trigger — the observations themselves stay out of the main page flow.
  const scopeInsights = (summary?.insights ?? []).filter(
    (i) => scope === "all" || i.scope === scope
  );
  const showInsightsTrigger = isCurrentMonth && isSensitiveRevealed && scopeInsights.length > 0;

  const handleDeleteTransaction = useCallback(async (id: string) => {
    if (!confirm("هل أنت متأكد من حذف هذه المعاملة؟")) return;
    try {
      const res = await fetch(`/api/finance/transactions/${id}`, { method: "DELETE" });
      if (res.ok) {
        await invalidate();
      } else {
        const data = await res.json();
        alert(data.error || "فشل حذف المعاملة.");
      }
    } catch {
      alert("حدث خطأ أثناء الحذف.");
    }
  }, [invalidate]);

  const localFiltered = transactions.filter((t) => {
    if (txFilter === "all") return true;
    if (txFilter === "expense") return t.type === "expense" || t.type === "withdrawal";
    if (txFilter === "income") return t.type === "deposit" || t.type === "income" || t.type === "sale" || t.type === "commission";
    if (txFilter === "trading") return t.type === "purchase" || t.type === "product_cost" || t.type === "sale" || t.type === "credit_sale";
    if (txFilter === "debts") return ["lending", "borrowing", "collection", "credit_sale"].includes(t.type);
    if (txFilter === "transfer") return t.type === "transfer";
    return true;
  });

  const filteredTransactions =
    txFilter === "expense" && expenseView ? expenseView.items : localFiltered;

  // Scope's three primary chips + the overflow chip (named after the active
  // non-primary filter, otherwise "المزيد").
  const primaryFilterDefs = TX_FILTERS.filter((f) => PRIMARY_BY_SCOPE[scope].includes(f.id));
  const restFilterDefs = TX_FILTERS.filter((f) => !PRIMARY_BY_SCOPE[scope].includes(f.id));
  const extraFilter = restFilterDefs.find((f) => f.id === txFilter);
  const showingCategories = txFilter === "expense" && expenseMode === "categories";

  const sortedProducts = useMemo(() => {
    const getVal = (p: (typeof products)[number]) =>
      p.inventoryValue !== undefined && p.inventoryValue !== null && p.inventoryValue > 0
        ? p.inventoryValue
        : (p.quantity || 0) * ((p.averageCost && p.averageCost > 0) ? p.averageCost : (p.purchasePrice || 0));

    return [...products].sort((a, b) => getVal(b) - getVal(a));
  }, [products]);

  // Persons visible in the Debts tab for the active scope:
  //   business → trade persons; personal → personal persons; all → everyone (incl. mixed).
  const scopedPersons = useMemo(() => {
    if (scope === "business") return persons.filter((p) => p.accountType === "trade");
    if (scope === "personal") return persons.filter((p) => p.accountType === "personal");
    return persons;
  }, [persons, scope]);

  const sortedPersons = useMemo(() => {
    return [...scopedPersons].sort((a, b) => {
      const balA = a.balance ?? 0;
      const balB = b.balance ?? 0;

      const groupA = balA > 0 ? 1 : balA < 0 ? 2 : 3;
      const groupB = balB > 0 ? 1 : balB < 0 ? 2 : 3;

      if (groupA !== groupB) {
        return groupA - groupB;
      }

      // Group 1: bal > 0 (يدين لي) -> from highest to lowest
      if (groupA === 1) {
        return balB - balA;
      }

      // Group 2: bal < 0 (أدين له) -> from highest absolute debt to lowest
      if (groupA === 2) {
        return Math.abs(balB) - Math.abs(balA);
      }

      // Group 3: bal === 0 (مسوَّى) -> sort alphabetically by name
      return (a.name || "").localeCompare(b.name || "", "ar");
    });
  }, [scopedPersons]);

  /** Masked money formatter honouring the sensitive-data reveal state. */
  const money = useCallback(
    (val: number | undefined | null) => {
      if (val === undefined || val === null) return "—";
      return isSensitiveRevealed ? formatMoney(val) : "••••••";
    },
    [isSensitiveRevealed]
  );

  /** Opens the explainable-number bottom sheet for a metric. */
  const [breakdownMetric, setBreakdownMetric] = useState<string | null>(null);
  /** Metric waiting on a successful unlock — opened right after reveal. */
  const [pendingMetric, setPendingMetric] = useState<string | null>(null);
  const openBreakdown = useCallback(
    (metric: string) => {
      if (!isSensitiveRevealed) {
        // الأرقام مخفية → اطلب كلمة المرور ثم افتح التفاصيل بعد الفك
        setPendingMetric(metric);
        setIsUnlockModalOpen(true);
        return;
      }
      setBreakdownMetric(metric);
    },
    [isSensitiveRevealed, setPendingMetric, setBreakdownMetric]
  );

  // ── Auth gates ─────────────────────────────────────────────
  if (authStatus === "checking") {
    return (
      <AppShell>
        <div className="flex items-center justify-center min-h-[60vh]">
          <p className="text-sm text-text-muted animate-pulse">جاري التحقق...</p>
        </div>
      </AppShell>
    );
  }

  if (authStatus === "unauthenticated") {
    return (
      <AppShell>
        <LoginModal onSuccess={() => setAuthStatus("authenticated")} />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="px-3 pt-3 pb-4 space-y-3 max-w-2xl mx-auto">

        {/* ── Header ─────────────────────────────────────────── */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-black flex items-center gap-1.5 leading-tight">
              <span>💰</span>
              <span className="truncate">المالية</span>
            </h1>
            {refreshing && (
              <p className="text-[11px] text-text-muted mt-0.5 leading-tight flex items-center gap-1.5">
                <span className="text-[10px] text-primary animate-pulse">تحديث...</span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setIsTxModalOpen(true)}
              className="flex items-center gap-1 bg-primary text-white text-xs font-bold py-2 px-3 min-h-[44px] rounded-xl active:scale-95 transition-transform"
            >
              <span className="text-sm leading-none">+</span>
              <span>جديدة</span>
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsMenuOpen((v) => !v)}
                aria-label="المزيد"
                aria-expanded={isMenuOpen}
                className="w-11 h-11 flex items-center justify-center rounded-xl bg-surface border border-border text-text-muted hover:text-primary hover:border-primary/40 active:scale-95 transition-all text-lg"
              >
                ⋯
              </button>
              {isMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setIsMenuOpen(false)} />
                  <div className="absolute left-0 top-full mt-1 z-50 w-44 bg-surface border border-border rounded-2xl shadow-lg overflow-hidden">
                    <BackupButton variant="menu" onNavigate={() => setIsMenuOpen(false)} />
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsSettingsOpen(true);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2 px-3 text-right text-xs font-bold text-text border-t border-border active:bg-bg"
                    >
                      <span>⚙️</span>
                      <span>الإعدادات والبيانات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        handleLogout();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2 px-3 text-right text-xs font-bold text-rose-500 border-t border-border active:bg-bg"
                    >
                      <span>🚪</span>
                      <span>تسجيل الخروج</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ── Scope segmented control — sticky under the header ─ */}
        <div
          className="sticky top-0 z-30 -mx-3 px-3 pb-2 bg-bg/90 backdrop-blur-sm"
          style={{ paddingTop: "calc(0.5rem + env(safe-area-inset-top))" }}
        >
          <div
            role="group"
            aria-label="نطاق العرض"
            className="grid grid-cols-3 gap-1 bg-surface border border-border p-1 rounded-2xl"
          >
            {SCOPE_OPTIONS.map(({ id, label }) => {
              const active = scope === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setScope(id)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-xl text-sm font-bold transition-all ${active
                    ? "bg-primary text-white shadow-xs"
                    : "text-text-muted hover:text-text"
                    }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sensitive metrics control header */}
        <div className="flex items-center justify-between text-xs px-1">
          <span className="text-[11px] font-bold text-text-muted flex items-center gap-1.5">
            <span>{isSensitiveRevealed ? "🔓" : "🔒"}</span>
            <span>الأرصدة {isSensitiveRevealed ? "(ظاهرة)" : "(مخفية)"}</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {showInsightsTrigger && (
              <button
                type="button"
                onClick={() => setIsInsightsOpen(true)}
                aria-label="الملاحظات"
                className="relative text-[10px] font-bold px-2.5 py-1 rounded-xl transition-all active:scale-95 flex items-center gap-1 cursor-pointer bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20"
              >
                <span>💡</span>
                <span>ملاحظات</span>
                <span className="min-w-4 h-4 px-1 flex items-center justify-center rounded-full bg-amber-500 text-white text-[9px] leading-none">
                  {scopeInsights.length}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isSensitiveRevealed) {
                  lockSensitive();
                } else {
                  setIsUnlockModalOpen(true);
                }
              }}
              className={`text-[10px] font-bold px-2.5 py-1 rounded-xl transition-all active:scale-95 flex items-center gap-1 cursor-pointer ${isSensitiveRevealed
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/20"
                : "bg-primary/10 text-primary border border-primary/20 hover:bg-primary/20"
                }`}
            >
              <span>{isSensitiveRevealed ? "🔒 قفل وإخفاء" : "🔑 فك القفل"}</span>
            </button>
          </div>
        </div>

        {/* ── Scope-aware hero + KPI cards ───────────────────── */}
        {!summary ? (
          <div className="space-y-3">
            <div className="bg-surface border border-border rounded-2xl p-4 animate-pulse space-y-3">
              <div className="h-3 w-24 bg-border/60 rounded" />
              <div className="h-7 w-40 bg-border/60 rounded" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="bg-surface border border-border rounded-2xl p-3 h-16 animate-pulse" />
              ))}
            </div>
          </div>
        ) : scope === "all" ? (
          <>
            {/* Liquidity hero — main number */}
            <TappableMetric metric="wallets" onOpen={openBreakdown}>
              <div className="w-full bg-surface border border-border rounded-2xl p-4 flex items-center justify-between shadow-xs text-right">
                <div>
                  <p className="text-[11px] text-text-muted font-bold flex items-center gap-1.5">
                    <span>السيولة</span>
                    {!isSensitiveRevealed && <span className="text-[10px] opacity-60">🔒</span>}
                  </p>
                  <p className={`text-2xl font-black mt-0.5 leading-none ${isSensitiveRevealed ? "text-text tracking-tight" : "text-text-muted tracking-widest select-none"}`}>
                    {money(Math.round(summary.liquidity))}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-xl shrink-0">
                  💵
                </div>
              </div>
            </TappableMetric>

            {/* Two small chips */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "صافي ما أملك", icon: "💎", color: "text-emerald-500", val: summary.netWorth, metric: "netWorth" },
                { label: "الديون", icon: "🤝", color: "text-violet-500", val: summary.debtsOwedToMe - summary.debtsIOwe, metric: "debtsNet" },
              ].map(({ label, icon, color, val, metric }) => (
                <TappableMetric key={label} metric={metric} onOpen={openBreakdown}>
                  <div className="bg-surface border border-border rounded-2xl px-3 py-2 flex flex-col gap-1 text-right shadow-2xs">
                    <span className={`flex items-center gap-1 text-[10px] font-bold ${color}`}>
                      <span className="shrink-0">{icon}</span>
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="text-xs font-black text-text leading-none">{money(Math.round(val))}</span>
                  </div>
                </TappableMetric>
              ))}
            </div>
          </>
        ) : scope === "business" ? (
          <>
            {/* Profit hero — single row, the whole card is tappable */}
            <TappableMetric metric="profitThisMonth" onOpen={openBreakdown}>
              <div className="w-full bg-surface border border-border rounded-2xl p-4 flex items-center justify-between shadow-xs text-right">
                <div className="min-w-0">
                  <p className="text-[11px] text-text-muted font-bold">
                    {isCurrentMonth ? "ربح هذا الشهر · تجارة" : `ربح ${formatMonthLabel(activeMonthKey)} · تجارة`}
                  </p>
                  <p className={`text-3xl font-black mt-0.5 leading-none tracking-tight ${summary.business.profitThisMonth >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    }`}>
                    {money(Math.round(summary.business.profitThisMonth))}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-xl shrink-0">
                  📈
                </div>
              </div>
            </TappableMetric>

            {/* Two small chips */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "المخزون", icon: "📦", color: "text-amber-500", val: summary.business.inventoryValue, metric: "inventory" },
                { label: "لي عند الناس", icon: "📥", color: "text-emerald-500", val: summary.business.receivables, metric: "receivables" },
              ].map(({ label, icon, color, val, metric }) => (
                <TappableMetric key={label} metric={metric} onOpen={openBreakdown}>
                  <div className="bg-surface border border-border rounded-2xl px-3 py-2 flex flex-col gap-1 text-right shadow-2xs">
                    <span className={`flex items-center gap-1 text-[10px] font-bold ${color}`}>
                      <span className="shrink-0">{icon}</span>
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="text-xs font-black text-text leading-none">{money(Math.round(val))}</span>
                  </div>
                </TappableMetric>
              ))}
            </div>
          </>
        ) : (
          <>
            {/* Personal month hero — single row, the whole card is tappable */}
            <TappableMetric metric="personalNet" onOpen={openBreakdown}>
              <div className="w-full bg-surface border border-border rounded-2xl p-4 flex items-center justify-between shadow-xs text-right">
                <div className="min-w-0">
                  <p className="text-[11px] text-text-muted font-bold">
                    {isCurrentMonth ? "صافي الشهر · شخصي" : `صافي ${formatMonthLabel(activeMonthKey)} · شخصي`}
                  </p>
                  <p className={`text-3xl font-black mt-0.5 leading-none tracking-tight ${summary.personal.netThisMonth >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    }`}>
                    {money(Math.round(summary.personal.netThisMonth))}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-2xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-xl shrink-0">
                  🏠
                </div>
              </div>
            </TappableMetric>

            {/* Two small chips */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "الدخل", icon: "💰", color: "text-emerald-500", val: summary.personal.incomeThisMonth, metric: "income" },
                { label: "المصروفات", icon: "🧾", color: "text-rose-500", val: summary.personal.expensesThisMonth, metric: "personalExpenses" },
              ].map(({ label, icon, color, val, metric }) => (
                <TappableMetric key={label} metric={metric} onOpen={openBreakdown}>
                  <div className="bg-surface border border-border rounded-2xl px-3 py-2 flex flex-col gap-1 text-right shadow-2xs">
                    <span className={`flex items-center gap-1 text-[10px] font-bold ${color}`}>
                      <span className="shrink-0">{icon}</span>
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="text-xs font-black text-text leading-none">{money(Math.round(val))}</span>
                  </div>
                </TappableMetric>
              ))}
            </div>
          </>
        )}

        {/* ── Dues: overdue + upcoming installments ─────────── */}
        {dues.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <span>🔔</span>
              <span>مستحقات قريبة ومتأخرات</span>
              <span className="min-w-5 h-5 px-1.5 flex items-center justify-center rounded-full bg-rose-500 text-white text-[10px] leading-none">
                {dues.length}
              </span>
            </h3>
            <div className="space-y-2">
              {dues.map((d) => {
                const isOverdue = d.state === "overdue";
                const dueLabel = d.nextDue
                  ? new Date(d.nextDue).toLocaleDateString("ar-EG", { day: "numeric", month: "short" })
                  : "";
                const whenLabel =
                  d.daysUntilDue === 0
                    ? "اليوم"
                    : d.daysUntilDue === 1
                      ? "بكرة"
                      : d.daysUntilDue === 2
                        ? "بعد يومين"
                        : `بعد ${d.daysUntilDue} أيام`;
                return (
                  <button
                    key={d.personId}
                    type="button"
                    onClick={() => setSelectedPersonId(d.personId)}
                    className={`w-full bg-surface border p-3.5 rounded-2xl flex items-center gap-3 shadow-2xs active:scale-[0.98] transition-transform text-right cursor-pointer ${isOverdue ? "border-rose-500/30" : "border-amber-500/30"
                      }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${isOverdue
                        ? "bg-rose-500/10 border border-rose-500/20 text-rose-500"
                        : "bg-amber-500/10 border border-amber-500/20 text-amber-500"
                        }`}
                    >
                      {isOverdue ? "⚠️" : "⏰"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-bold truncate">{d.name}</h4>
                      <p className={`text-[11px] mt-0.5 ${isOverdue ? "text-rose-500 font-bold" : "text-amber-600 dark:text-amber-400 font-bold"}`}>
                        {isOverdue
                          ? `قسط متأخر ${formatMoney(d.overdueAmount)} — متأخر ${d.monthsBehind} ${d.monthsBehind === 1 ? "شهر" : "أشهر"}`
                          : `قسط ${formatMoney(d.planAmount)} مستحق ${dueLabel} (${whenLabel})`}
                      </p>
                    </div>
                    <div className="text-left shrink-0 flex items-center gap-2">
                      <div>
                        <p className="text-[10px] text-text-muted font-bold leading-none mb-0.5">يدين لك</p>
                        <p className="text-sm font-black leading-none text-emerald-500">
                          {formatMoney(d.balance)}
                        </p>
                      </div>
                      <span className="text-text-muted text-xs opacity-50">›</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Tab Bar — icon + short label, no overflow ──────── */}
        <div className="grid grid-cols-4 gap-1 bg-surface border border-border p-1 rounded-2xl">
          {TABS.map(({ id, label, icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 rounded-xl text-[10px] font-bold transition-all leading-tight ${active
                  ? "bg-primary text-white shadow-xs"
                  : "text-text-muted hover:text-text"
                  }`}
              >
                <span className="text-base leading-none">{icon}</span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* ══════════════════════════════════════════════════════
            TAB 1 — Transactions
        ══════════════════════════════════════════════════════ */}
        {activeTab === "transactions" && (
          <div className="space-y-3">

            {/* Filter chips — scope's three + an overflow chip */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5">
                {primaryFilterDefs.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setTxFilter(f.id)}
                    className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-bold transition-all ${txFilter === f.id
                      ? "bg-primary/10 border-primary text-primary"
                      : "bg-surface border-border text-text-muted"
                      }`}
                  >
                    {f.label}
                  </button>
                ))}
                <button
                  onClick={() => setShowMoreFilters((v) => !v)}
                  className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-bold transition-all ${extraFilter
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-surface border-border text-text-muted"
                    }`}
                >
                  {extraFilter ? extraFilter.label : "المزيد"} ▾
                </button>
              </div>
              {showMoreFilters && (
                <div className="flex flex-wrap gap-1.5">
                  {restFilterDefs.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        setTxFilter(f.id);
                        setShowMoreFilters(false);
                      }}
                      className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-bold transition-all ${txFilter === f.id
                        ? "bg-primary/10 border-primary text-primary"
                        : "bg-surface border-border text-text-muted"
                        }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {txFilter === "expense" && (
              <div className="flex gap-1.5">
                {EXPENSE_MODES.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setExpenseMode(m.id)}
                    className={`flex-1 py-2 min-h-[40px] rounded-xl border text-xs font-bold transition-all ${expenseMode === m.id
                      ? "bg-primary/10 border-primary text-primary"
                      : "bg-surface border-border text-text-muted"
                      }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
            {showingCategories ? (
              <CategoryExpensesView
                refreshKey={transactions}
                onEditTransaction={(tx) => setEditingTransaction(tx)}
                onDeleteTransaction={(id) => handleDeleteTransaction(id)}
                onManageCategories={() => setIsSettingsOpen(true)}
              />
            ) : (
              <>
                {txFilter === "expense" && (
                  <ExpenseTotalCard refreshKey={transactions} onListChange={setExpenseView} scope={scope} />
                )}
                {loading || txLoading || (txFilter === "expense" && expenseView?.loading) ? (
                  <div className="py-10 text-center text-text-muted text-xs animate-pulse">
                    جاري تحميل المعاملات...
                  </div>
                ) : filteredTransactions.length === 0 ? (
                  <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                    <span className="text-4xl block">🧾</span>
                    <p className="text-sm font-bold">لا توجد معاملات</p>
                    <p className="text-xs text-text-muted">اضغط على + جديدة لتسجيل أول معاملة</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredTransactions.map((tx) => {
                      const cfg = TRANSACTION_TYPE_CONFIG[tx.type];
                      const walletObj = typeof tx.walletId === "object" ? tx.walletId : null;
                      const personObj = typeof tx.personId === "object" ? tx.personId : null;
                      const productObj = typeof tx.productId === "object" ? tx.productId : null;
                      const catObj = typeof tx.categoryId === "object" ? tx.categoryId : null;

                      const amountColor =
                        cfg.sign === "+" ? "text-emerald-500"
                          : cfg.sign === "-" ? "text-rose-500"
                            : "text-sky-500";

                      return (
                        <div
                          key={tx._id}
                          role="button"
                          onClick={() => setEditingTransaction(tx)}
                          className="bg-surface border border-border rounded-2xl p-3 flex items-center gap-3 shadow-2xs min-h-[44px] active:bg-bg cursor-pointer"
                        >
                          {/* Icon */}
                          <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${cfg.bgColor}`}>
                            {cfg.icon}
                          </div>

                          {/* Body — takes remaining space, clips gracefully */}
                          <div className="flex-1 min-w-0 space-y-0.5">
                            {/* Row 1: type label + tags */}
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold shrink-0">{cfg.label}</span>
                              {tx.scope && (
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold shrink-0 ${tx.scope === "business"
                                  ? "bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                  : "bg-violet-500/10 text-violet-600 dark:text-violet-400"
                                  }`}>
                                  {tx.scope === "business" ? "تجارة" : "شخصي"}
                                </span>
                              )}
                              {catObj && (
                                <span className="text-[10px] bg-bg px-1.5 py-0.5 rounded-md text-text-muted border border-border shrink-0">
                                  {catObj.name}
                                </span>
                              )}
                              {productObj && (
                                <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-md font-bold shrink-0 max-w-[90px] truncate">
                                  {productObj.name}{tx.quantity ? ` ×${tx.quantity}` : ""}
                                </span>
                              )}
                              {personObj && (
                                <span className="text-[10px] bg-violet-500/10 text-violet-600 dark:text-violet-400 px-1.5 py-0.5 rounded-md font-bold shrink-0 max-w-[80px] truncate">
                                  👤 {personObj.name}
                                </span>
                              )}
                            </div>
                            {/* Row 2: meta */}
                            <div className="flex items-center gap-1.5 text-[10px] text-text-muted flex-wrap leading-tight">
                              {walletObj && <span className="truncate max-w-[70px]">💳 {walletObj.name}</span>}
                              <span>
                                {new Date(tx.date).toLocaleDateString("ar-EG", { day: "numeric", month: "short" })}
                              </span>
                              {tx.notes && (
                                <span className="truncate max-w-[100px]">{tx.notes}</span>
                              )}
                            </div>
                          </div>

                          {/* Amount + delete */}
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <p className={`text-sm font-black leading-none ${amountColor}`}>
                              {cfg.sign} {formatMoney(tx.amount)}
                            </p>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteTransaction(tx._id);
                              }}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[10px] text-text-muted hover:text-rose-500 rounded-lg hover:bg-rose-500/10 transition-colors leading-none"
                              title="حذف"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* Load More (both expense views keep their own lists) */}
                {txFilter !== "expense" && txHasMore && (
                  <div className="pt-2 pb-1 text-center">
                    <button
                      onClick={loadMoreTransactions}
                      disabled={txLoadingMore}
                      className="text-xs font-bold text-primary bg-primary/10 border border-primary/20 px-4 py-2 rounded-xl active:scale-95 transition-all disabled:opacity-50"
                    >
                      {txLoadingMore ? "جاري التحميل..." : "عرض معاملات أقدم (+20)"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════
            TAB 2 — Wallets
        ══════════════════════════════════════════════════════ */}
        {activeTab === "wallets" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">المحافظ النشطة</h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => setIsWalletModalOpen(true)}
                  className="text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded-xl active:scale-95 transition-all shrink-0"
                >
                  + إضافة
                </button>
              </div>
            </div>

            {wallets.length === 0 ? (
              <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                <span className="text-4xl block">💳</span>
                <p className="text-sm font-bold">لا توجد محافظ</p>
                <p className="text-xs text-text-muted">أضف محفظتك الأولى (كاش، بنك، إلكترونية)</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {wallets.map((w) => {
                  const cfg = WALLET_TYPE_CONFIG[w.type] ?? { label: "أخرى", icon: "💳" };
                  return (
                    <div
                      key={w._id}
                      className="bg-surface border border-border p-3.5 rounded-2xl flex flex-col gap-2.5 shadow-2xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-2xl shrink-0">{cfg.icon}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h4 className="text-sm font-bold truncate">{w.name}</h4>
                          </div>
                          <span className="text-[10px] text-text-muted">{cfg.label}</span>
                        </div>
                      </div>
                      <div className="pt-2 border-t border-border/50 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-text-muted">الرصيد</span>
                          <span className="text-sm font-black text-primary">
                            {formatMoney(w.balance ?? 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════
            TAB 3 — Assets & Gold
        ══════════════════════════════════════════════════════ */}
        {activeTab === "assets" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold">الأصول والمخزون</h3>
                <p className="text-[11px] text-text-muted">اضغط على الأصل لعرض تفاصيله ومعاملاته وتعديله</p>
              </div>
              <button
                onClick={() => setIsProductModalOpen(true)}
                className="text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded-xl active:scale-95 transition-all shrink-0"
              >
                + إضافة
              </button>
            </div>

            {products.length === 0 ? (
              <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                <span className="text-4xl block">📦</span>
                <p className="text-sm font-bold">لا توجد أصول</p>
                <p className="text-xs text-text-muted">أضف الذهب أو البضاعة لتتبع قيمتها</p>
              </div>
            ) : (
              <div className="space-y-2">
                {sortedProducts.map((p) => {
                  const assetValue = (p.inventoryValue !== undefined && p.inventoryValue !== null && p.inventoryValue > 0)
                    ? p.inventoryValue
                    : (p.quantity || 0) * ((p.averageCost && p.averageCost > 0) ? p.averageCost : (p.purchasePrice || 0));

                  const unitCost = (p.averageCost && p.averageCost > 0)
                    ? p.averageCost
                    : (p.purchasePrice || (p.quantity > 0 && assetValue > 0 ? assetValue / p.quantity : 0));

                  return (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setSelectedProductId(p._id)}
                      className="w-full bg-surface border border-border p-3.5 rounded-2xl flex items-center gap-3 shadow-2xs active:scale-[0.98] transition-transform text-right hover:border-amber-500/30 cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center text-lg shrink-0">
                        🪙
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-sm font-bold truncate">{p.name}</h4>
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-text-muted mt-0.5">
                          <span>الكمية: {formatNumber(p.quantity)}</span>
                          <span>·</span>
                          <span>متوسط التكلفة: {formatMoney(unitCost)}</span>
                        </div>
                      </div>
                      <div className="text-left shrink-0 flex items-center gap-2">
                        <div>
                          <p className="text-[10px] text-text-muted font-bold leading-none mb-0.5">القيمة</p>
                          <p className="text-sm font-black text-amber-600 dark:text-amber-400 leading-none">
                            {formatMoney(assetValue)}
                          </p>
                        </div>
                        <span className="text-text-muted text-xs opacity-50">›</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ══════════════════════════════════════════════════════
            TAB 4 — Debts & Persons
        ══════════════════════════════════════════════════════ */}
        {activeTab === "debts" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold">الديون والمستحقات</h3>
                <p className="text-[11px] text-text-muted">اضغط على الشخص لعرض تفاصيله وتعديله</p>
              </div>
              <button
                onClick={() => setIsPersonModalOpen(true)}
                className="text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded-xl active:scale-95 transition-all shrink-0"
              >
                + إضافة
              </button>
            </div>

            {scopedPersons.length === 0 ? (
              <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                <span className="text-4xl block">👥</span>
                <p className="text-sm font-bold">
                  {scope === "business"
                    ? "لا توجد جهات تجارية"
                    : scope === "personal"
                      ? "لا توجد جهات شخصية"
                      : "لا توجد جهات مالية"}
                </p>
                <p className="text-xs text-text-muted">أضف الأشخاص لتتبع الديون والأقساط</p>
              </div>
            ) : (
              <div className="space-y-2">
                {sortedPersons.map((p) => {
                  const bal = p.balance ?? 0;
                  const owesMe = bal > 0;
                  const iOwe = bal < 0;
                  return (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setSelectedPersonId(p._id)}
                      className="w-full bg-surface border border-border p-3.5 rounded-2xl flex items-center gap-3 shadow-2xs active:scale-[0.98] transition-transform text-right"
                    >
                      <div className="w-9 h-9 rounded-xl bg-violet-500/10 border border-violet-500/20 text-violet-500 flex items-center justify-center text-base shrink-0">
                        👤
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold truncate">{p.name}</h4>
                          {p.installmentStatus?.state === "overdue" && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-500 shrink-0">
                              متأخر {formatMoney(p.installmentStatus.overdueAmount)}
                            </span>
                          )}
                          {p.installmentStatus?.state === "ok" && p.installmentStatus.nextDue && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-border/60 text-text-muted shrink-0">
                              قسط {new Date(p.installmentStatus.nextDue).toLocaleDateString("ar-EG")}
                            </span>
                          )}
                        </div>
                        {(p.phone || p.notes) && (
                          <div className="flex gap-2 text-[10px] text-text-muted mt-0.5">
                            {p.phone && <span className="truncate">📞 {p.phone}</span>}
                            {p.notes && <span className="truncate">{p.notes}</span>}
                          </div>
                        )}
                      </div>
                      <div className="text-left shrink-0 flex items-center gap-2">
                        <div>
                          <p className="text-[10px] text-text-muted font-bold leading-none mb-0.5">
                            {owesMe ? "يدين لك" : iOwe ? "تدين له" : "مسوَّى"}
                          </p>
                          <p className={`text-sm font-black leading-none ${owesMe ? "text-emerald-500" : iOwe ? "text-rose-500" : "text-text-muted"
                            }`}>
                            {formatMoney(Math.abs(bal))}
                          </p>
                        </div>
                        <span className="text-text-muted text-xs opacity-50">›</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Modals ─────────────────────────────────────────── */}
        <NewTransactionModal
          isOpen={isTxModalOpen || Boolean(editingTransaction)}
          onClose={() => { setIsTxModalOpen(false); setEditingTransaction(null); }}
          onSuccess={invalidate}
          onRefreshData={invalidate}
          wallets={wallets}
          persons={persons}
          products={products}
          categories={categories}
          editTransaction={editingTransaction ?? undefined}
        />
        <AddWalletModal
          isOpen={isWalletModalOpen}
          onClose={() => setIsWalletModalOpen(false)}
          onSuccess={invalidate}
        />
        <AddProductModal
          isOpen={isProductModalOpen}
          onClose={() => setIsProductModalOpen(false)}
          onSuccess={invalidate}
          wallets={wallets}
        />
        <AddPersonModal
          isOpen={isPersonModalOpen}
          onClose={() => setIsPersonModalOpen(false)}
          onSuccess={invalidate}
          wallets={wallets}
        />
        <PersonDrawer
          personId={selectedPersonId}
          onClose={() => setSelectedPersonId(null)}
          onMutated={() => { setSelectedPersonId(null); invalidate(); }}
          wallets={wallets}
        />
        <ProductDrawer
          productId={selectedProductId}
          onClose={() => setSelectedProductId(null)}
          onMutated={invalidate}
          onEditTransaction={(tx) => setEditingTransaction(tx)}
        />
        <FinanceSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          categories={categories}
          onMutated={invalidate}
        />
        <SensitiveDataUnlockModal
          isOpen={isUnlockModalOpen}
          onClose={() => {
            setIsUnlockModalOpen(false);
            setPendingMetric(null);
          }}
          onSuccess={() => {
            revealSensitive();
            writeUnlockAt();
            if (pendingMetric) {
              setBreakdownMetric(pendingMetric);
              setPendingMetric(null);
            }
          }}
        />
        <BreakdownSheet
          metric={breakdownMetric}
          scope={scope}
          month={activeMonthKey}
          currentMonthKey={todayMonth}
          onMonthChange={setMonth}
          onClose={() => setBreakdownMetric(null)}
          onOpenMetric={setBreakdownMetric}
          onOpenPerson={(id) => {
            setBreakdownMetric(null);
            setSelectedPersonId(id);
          }}
          onOpenProduct={(id) => {
            setBreakdownMetric(null);
            setSelectedProductId(id);
          }}
          onShowTransactions={(nextScope, m) => {
            setScope(nextScope);
            setActiveTab("transactions");
            const nextFilter =
              m === "income"
                ? "income"
                : m === "personalExpenses"
                  ? "expense"
                  : m === "netProfit" || m === "profitThisMonth"
                    ? "trading"
                    : "all";
            setTxFilter(nextFilter);
            if (nextFilter === "expense") setExpenseMode("list");
          }}
        />
        <InsightsSheet
          insights={scopeInsights}
          isOpen={isInsightsOpen}
          onClose={() => setIsInsightsOpen(false)}
          onOpenMetric={(m) => {
            setIsInsightsOpen(false);
            openBreakdown(m);
          }}
        />
      </div>
    </AppShell>
  );
}
