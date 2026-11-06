// app/finance/page.tsx
"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import AppShell from "@/components/layout/AppShell";
import {
  TRANSACTION_TYPE_CONFIG,
  WALLET_TYPE_CONFIG,
  formatMoney,
  formatNumber,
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
import { useFinanceData, clearFinanceCache } from "@/features/finance/hooks/useFinanceData";
import ExpenseTotalCard, { type ExpenseListView } from "@/features/finance/components/ExpenseTotalCard";
import CategoryExpensesView from "@/features/finance/components/CategoryExpensesView";
import BackupButton from "@/features/finance/components/BackupButton";

type ActiveTab = "transactions" | "wallets" | "assets" | "debts";
type AuthStatus = "checking" | "authenticated" | "unauthenticated";

const TABS: { id: ActiveTab; label: string; icon: string }[] = [
  { id: "transactions", label: "المعاملات", icon: "🧾" },
  { id: "wallets", label: "المحافظ", icon: "💳" },
  { id: "assets", label: "الأصول", icon: "🪙" },
  { id: "debts", label: "الديون", icon: "🤝" },
];

const TX_FILTERS = [
  { id: "all", label: "الكل" },
  { id: "expense", label: "مصروفات" },
  { id: "categories", label: "التصنيفات 🏷️" },
  { id: "income", label: "مداخيل" },
  { id: "trading", label: "بيع وشراء" },
  { id: "debts", label: "ديون" },
  { id: "transfer", label: "تحويلات" },
];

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
  const [txFilter, setTxFilter] = useState("all");
  const [expenseView, setExpenseView] = useState<ExpenseListView | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<import("@/features/finance/client-types").ClientTransaction | null>(null);

  // ── Auth check on mount ────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/finance/summary");
        setAuthStatus(res.status === 401 || res.status === 403 ? "unauthenticated" : "authenticated");
      } catch {
        setAuthStatus("unauthenticated");
      }
    })();
  }, []);

  const handleLogout = async () => {
    clearFinanceCache();
    await fetch("/api/auth/logout", { method: "POST" });
    setAuthStatus("unauthenticated");
  };

  // const handleSyncWallets = async () => {
  //   // if (syncingWallets) return;
  //   // setSyncingWallets(true);
  //   try {
  //     const res = await fetch("/api/finance/wallets/sync", { method: "POST" });
  //     const data = await res.json().catch(() => null);
  //     if (res.ok) {
  //       await invalidate();
  //       const msg = data?.message || "تمت المزامنة بنجاح.";
  //       if (data?.summary) {
  //         const { walletsWithDrift, totalWallets, totalDriftAbs } = data.summary;
  //         alert(
  //           walletsWithDrift === 0
  //             ? `✅ ${msg}`
  //             : `✅ ${msg}\n\nالتفاصيل:\n  • عدد المحافظ: ${totalWallets}\n  • محافظ تم إصلاحها: ${walletsWithDrift}\n  • الانحراف الكلي المُزاح: ${totalDriftAbs} ج.م`
  //         );
  //       } else {
  //         alert(`✅ ${msg}`);
  //       }
  //     } else {
  //       alert(`❌ فشلت المزامنة: ${data?.error || res.status}`);
  //     }
  //   } catch {
  //     alert("❌ حدث خطأ أثناء مزامنة المحافظ.");
  //   } finally {
  //     // setSyncingWallets(false);
  //   }
  // };

  // ── Finance data — from session cache or network ───────────
  const {
    summary, wallets, transactions, products, persons, categories,
    loading, refreshing, invalidate,
    loadMoreTransactions, txHasMore, txLoadingMore,
  } = useFinanceData(authStatus === "authenticated");

  // ⚠️ MUST be declared AFTER useFinanceData hook (wallets must be defined)
  // const walletsWithDrift = wallets.filter((w) => w.hasDrift);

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
    if (txFilter === "income") return t.type === "deposit" || t.type === "income" || t.type === "sale";
    if (txFilter === "trading") return t.type === "purchase" || t.type === "sale" || t.type === "credit_sale";
    if (txFilter === "debts") return ["lending", "borrowing", "collection", "credit_sale"].includes(t.type);
    if (txFilter === "transfer") return t.type === "transfer";
    return true;
  });

  const filteredTransactions =
    txFilter === "expense" && expenseView ? expenseView.items : localFiltered;

  const sortedProducts = useMemo(() => {
    const getVal = (p: (typeof products)[number]) =>
      p.inventoryValue !== undefined && p.inventoryValue !== null && p.inventoryValue > 0
        ? p.inventoryValue
        : (p.quantity || 0) * ((p.averageCost && p.averageCost > 0) ? p.averageCost : (p.purchasePrice || 0));

    return [...products].sort((a, b) => getVal(b) - getVal(a));
  }, [products]);

  const sortedPersons = useMemo(() => {
    return [...persons].sort((a, b) => {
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
  }, [persons]);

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

  // ── Tab badge counts ───────────────────────────────────────
  const tabCount: Record<ActiveTab, number | null> = {
    transactions: null,
    wallets: wallets.length,
    assets: products.length,
    debts: persons.length,
  };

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
            <p className="text-[11px] text-text-muted mt-0.5 leading-tight flex items-center gap-1.5">
              <span>السيولة · الأصول · الديون</span>
              {refreshing && (
                <span className="text-[10px] text-primary animate-pulse">تحديث...</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setIsTxModalOpen(true)}
              className="flex items-center gap-1 bg-primary text-white text-xs font-bold py-2 px-3 rounded-xl active:scale-95 transition-transform"
            >
              <span className="text-sm leading-none">+</span>
              <span>جديدة</span>
            </button>
            <BackupButton />
            <button
              onClick={() => setIsSettingsOpen(true)}
              title="إعدادات وبيانات المالية"
              className="w-8 h-8 flex items-center justify-center rounded-xl bg-surface border border-border text-text-muted hover:text-primary hover:border-primary/40 active:scale-95 transition-all text-base"
            >
              ⚙️
            </button>
            <button
              onClick={handleLogout}
              title="تسجيل الخروج"
              className="w-8 h-8 flex items-center justify-center rounded-xl bg-surface border border-border text-text-muted hover:text-rose-500 hover:border-rose-500/40 active:scale-95 transition-all text-base"
            >
              🚪
            </button>
          </div>
        </div>

        {/* ── Summary Cards ──────────────────────────────────── */}
        {/* Net Worth — full width hero */}
        <button
          type="button"
          onClick={() => {
            if (!isSensitiveRevealed) {
              setIsUnlockModalOpen(true);
            }
          }}
          className={`w-full bg-surface border border-border rounded-2xl p-4 flex items-center justify-between shadow-xs text-right transition-all active:scale-[0.99] ${!isSensitiveRevealed ? "hover:border-primary/40 cursor-pointer group" : "cursor-default"
            }`}
        >
          <div>
            <p className="text-[11px] text-text-muted font-bold flex items-center gap-1.5">
              <span>السيولة</span>
              {!isSensitiveRevealed && (
                <span className="text-[10px] opacity-60 group-hover:opacity-100 transition-opacity">🔒</span>
              )}
            </p>
            <p className={`text-2xl font-black mt-0.5 leading-none ${isSensitiveRevealed ? "text-text tracking-tight" : "text-text-muted tracking-widest select-none"
              }`}>
              {isSensitiveRevealed ? (summary ? formatMoney(summary.liquidity) : "—") : "••••••"}
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-xl shrink-0">
            💵
          </div>
        </button>

        {/* Sensitive metrics control header */}
        <div className="flex items-center justify-between text-xs px-1">
          <span className="text-[11px] font-bold text-text-muted flex items-center gap-1.5">
            <span>{isSensitiveRevealed ? "🔓" : "🔒"}</span>
            <span>بيانات {isSensitiveRevealed ? "(مكشوفة)" : "(محمية)"}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              if (isSensitiveRevealed) {
                setIsSensitiveRevealed(false);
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

        {/* 3 metric cards — equal columns, protected by password */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "مُتوقع ما أملك", icon: "💎", color: "text-emerald-500", val: summary?.netWorth },
            { label: "الأصول", icon: "📦", color: "text-amber-500", val: summary?.inventoryValue },
            { label: "الديون", icon: "🤝", color: "text-violet-500", val: summary ? summary.debtsOwedToMe - summary.debtsIOwe : undefined },
          ].map(({ label, icon, color, val }) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                if (!isSensitiveRevealed) {
                  setIsUnlockModalOpen(true);
                }
              }}
              className={`bg-surface border rounded-2xl p-3 flex flex-col gap-1.5 text-right transition-all ${!isSensitiveRevealed
                  ? "border-border hover:border-primary/40 cursor-pointer group shadow-2xs"
                  : "border-border cursor-default shadow-2xs"
                }`}
            >
              <div className={`flex items-center justify-between text-[10px] font-bold ${color}`}>
                <div className="flex items-center gap-1 min-w-0">
                  <span className="shrink-0">{icon}</span>
                  <span className="truncate">{label}</span>
                </div>
                {!isSensitiveRevealed && (
                  <span className="text-[10px] opacity-60 group-hover:opacity-100 transition-opacity shrink-0">🔒</span>
                )}
              </div>
              <p className={`text-xs font-black leading-none ${!isSensitiveRevealed
                  ? "text-text-muted tracking-widest select-none py-0.5"
                  : "text-text"
                }`}>
                {isSensitiveRevealed
                  ? (val !== undefined ? formatMoney(val) : "—")
                  : "••••••"}
              </p>
            </button>
          ))}
        </div>

        {/* ── Tab Bar — icon + short label, no overflow ──────── */}
        <div className="grid grid-cols-4 gap-1 bg-surface border border-border p-1 rounded-2xl">
          {TABS.map(({ id, label, icon }) => {
            const count = tabCount[id];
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
                {count !== null && count > 0 && (
                  <span className={`text-[9px] font-black leading-none ${active ? "opacity-80" : "text-text-muted"}`}>
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ══════════════════════════════════════════════════════
            TAB 1 — Transactions
        ══════════════════════════════════════════════════════ */}
        {activeTab === "transactions" && (
          <div className="space-y-3">

            {/* Filter strip — horizontal scroll */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none -mx-3 px-3">
              {TX_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setTxFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl whitespace-nowrap border text-xs font-bold shrink-0 transition-all ${txFilter === f.id
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-surface border-border text-text-muted"
                    }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {txFilter === "categories" ? (
              <CategoryExpensesView
                refreshKey={transactions}
                onEditTransaction={(tx) => setEditingTransaction(tx)}
                onDeleteTransaction={(id) => handleDeleteTransaction(id)}
                onManageCategories={() => setIsSettingsOpen(true)}
              />
            ) : (
              <>
                {txFilter === "expense" && (
                  <ExpenseTotalCard refreshKey={transactions} onListChange={setExpenseView} />
                )}
                {loading || (txFilter === "expense" && expenseView?.loading) ? (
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
                          className="bg-surface border border-border rounded-2xl p-3 flex items-center gap-3 shadow-2xs"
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

                          {/* Amount + actions */}
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <p className={`text-sm font-black leading-none ${amountColor}`}>
                              {cfg.sign} {formatMoney(tx.amount)}
                            </p>
                            <div className="flex items-center gap-0.5">
                              <button
                                onClick={() => setEditingTransaction(tx)}
                                className="text-[10px] text-text-muted hover:text-amber-500 px-1.5 py-0.5 rounded-lg hover:bg-amber-500/10 transition-colors leading-none"
                                title="تعديل"
                              >
                                ✏️
                              </button>
                              <button
                                onClick={() => handleDeleteTransaction(tx._id)}
                                className="text-[10px] text-text-muted hover:text-rose-500 px-1.5 py-0.5 rounded-lg hover:bg-rose-500/10 transition-colors leading-none"
                                title="حذف"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {/* ── Load More button ─────────────────────────── */}
                {txFilter !== "categories" && txFilter !== "expense" && txHasMore && (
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
                {/* <button
                  onClick={handleSyncWallets}
                  disabled={loading || refreshing}
                  className="text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-3 py-1.5 rounded-xl active:scale-95 transition-all disabled:opacity-50"
                  title="إعادة حساب أرصدة جميع المحافظ من المعاملات وتصحيح أي انحراف"
                >
                  {syncingWallets ? "جارٍ المزامنة..." : "🔄 مزامنة الأرصدة"}
                </button> */}
                <button
                  onClick={() => setIsWalletModalOpen(true)}
                  className="text-xs font-bold text-primary bg-primary/10 px-3 py-1.5 rounded-xl active:scale-95 transition-all shrink-0"
                >
                  + إضافة
                </button>
              </div>
            </div>

            {/* ⚠️ Drift Warning Banner — appears when ANY wallet has cached vs SSOT misalignment */}
            {/* {walletsWithDrift.length > 0 && (
              <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-3.5 space-y-2">
                <div className="flex items-start gap-2.5">
                  <span className="text-xl shrink-0">⚠️</span>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-black text-amber-700 dark:text-amber-400">
                      تم اكتشاف عدم اتساق في أرصدة {walletsWithDrift.length} محفظة
                    </h4>
                    <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80 mt-1 leading-relaxed">
                      هناك فرق بين الرصيد الظاهر في قاعدة البيانات والرصيد الحقيقي
                      المحسوب من المعاملات. هذا لا يؤثر على التحققات الزمنية
                      (تستخدم دائماً الرصيد الحقيقي)، لكن لحفظ اتساق بياناتك
                      اضغط "مزامنة الأرصدة".
                    </p>
                    <div className="mt-2 space-y-1">
                      {walletsWithDrift.map((w) => (
                        <div
                          key={w._id}
                          className="flex items-center justify-between text-[11px] px-2 py-1 bg-amber-500/10 rounded-lg"
                        >
                          <span className="font-bold text-amber-800 dark:text-amber-300">{w.name}</span>
                          <span className="text-amber-700 dark:text-amber-400">
                            فرق: {formatMoney(Math.abs(w.balanceDrift ?? 0))} ج.م
                          </span>
                        </div>
                      ))}
                    </div>
                    <button
                      onClick={handleSyncWallets}
                      disabled={syncingWallets}
                      className="mt-2.5 w-full py-2 bg-amber-500 text-white text-xs font-black rounded-xl active:scale-[0.98] transition-transform disabled:opacity-50"
                    >
                      {syncingWallets ? "جارٍ المزامنة..." : "🔄 إصلاح الانحراف الآن (مزامنة فورية)"}
                    </button>
                  </div>
                </div>
              </div>
            )} */}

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
                  // const isDrifted = Boolean(w.hasDrift);
                  return (
                    <div
                      key={w._id}
                      className={`bg-surface border p-3.5 rounded-2xl flex flex-col gap-2.5 shadow-2xs transition-colors ${"border-amber-500/40 ring-1 ring-amber-500/20"

                        }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-2xl shrink-0">{cfg.icon}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h4 className="text-sm font-bold truncate">{w.name}</h4>
                            {/* {isDrifted && (
                              <span
                                className="text-[9px] font-black text-amber-700 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.5 rounded shrink-0"
                                title="انحراف في الرصيد المخزن — اضغط مزامنة"
                              >
                                ⚠️ انحراف
                              </span>
                            )} */}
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
                        {/* {isDrifted && (
                          <div className="flex items-center justify-between text-[10px] text-amber-700/80 dark:text-amber-400/80">
                            <span>الرصيد المخزن</span>
                            <span className="font-bold line-through opacity-80">
                              {formatMoney(w.cachedBalance ?? 0)}
                            </span>
                          </div>
                        )} */}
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

            {persons.length === 0 ? (
              <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
                <span className="text-4xl block">👥</span>
                <p className="text-sm font-bold">لا توجد جهات مالية</p>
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
          onClose={() => setIsUnlockModalOpen(false)}
          onSuccess={() => setIsSensitiveRevealed(true)}
        />
      </div>
    </AppShell>
  );
}
