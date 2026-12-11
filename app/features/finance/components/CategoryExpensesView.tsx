"use client";

// app/features/finance/components/CategoryExpensesView.tsx
// Displays all available categories with the total amount spent per category
// for a selected date (day, month, year, or all-time), with expandable transaction details.

import { useEffect, useState } from "react";
import { formatMoney } from "@/features/finance/utils";
import type { ClientTransaction } from "@/features/finance/client-types";
import {
  fetchFinanceVersion,
  isCachedViewFresh,
  readCachedView,
  writeCachedView,
} from "@/features/finance/hooks/useFinanceData";

type DateMode = "day" | "month" | "year" | "all";

interface CategorySummaryItem {
  _id: string;
  name: string;
  total: number;
  count: number;
  percentage: number;
  transactions: ClientTransaction[];
}

interface CategorySummaryData {
  from: string | null;
  to: string | null;
  totalExpense: number;
  totalCount: number;
  categories: CategorySummaryItem[];
}

interface Props {
  refreshKey?: unknown;
  onEditTransaction?: (tx: ClientTransaction) => void;
  onDeleteTransaction?: (id: string) => void;
  onManageCategories?: () => void;
}

const pad = (n: number) => String(n).padStart(2, "0");

function getTodayString() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getThisMonthString() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function getThisYearString() {
  return String(new Date().getFullYear());
}

function getDateRange(mode: DateMode, value: string): { from: string; to: string } | null {
  if (mode === "all") return null;

  if (mode === "day") {
    const parts = value.split("-").map(Number);
    const [y, m, d] = parts;
    if (!y || !m || !d) return null;
    return {
      from: new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(),
      to: new Date(y, m - 1, d, 23, 59, 59, 999).toISOString(),
    };
  }

  if (mode === "month") {
    const parts = value.split("-").map(Number);
    const [y, m] = parts;
    if (!y || !m) return null;
    return {
      from: new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString(),
      to: new Date(y, m, 0, 23, 59, 59, 999).toISOString(),
    };
  }

  if (mode === "year") {
    const y = Number(value);
    if (!y) return null;
    return {
      from: new Date(y, 0, 1, 0, 0, 0, 0).toISOString(),
      to: new Date(y, 11, 31, 23, 59, 59, 999).toISOString(),
    };
  }

  return null;
}

export default function CategoryExpensesView({
  refreshKey,
  onEditTransaction,
  onDeleteTransaction,
  onManageCategories,
}: Props) {
  const [mode, setMode] = useState<DateMode>("day");
  const [day, setDay] = useState(getTodayString());
  const [month, setMonth] = useState(getThisMonthString());
  const [year, setYear] = useState(getThisYearString());

  const [data, setData] = useState<CategorySummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);

  // New category creation state
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [creatingCat, setCreatingCat] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  const currentValue = mode === "day" ? day : mode === "month" ? month : mode === "year" ? year : "";

  // Fetch summary from API
  const fetchSummary = async () => {
    setError(null);
    // Persistent, version-gated cache per period: reopening this view (or
    // returning to a period already seen) renders instantly with no
    // download while the dataset is unchanged.
    const cacheKey = `categories_${mode}_${currentValue || "all"}`;
    const cached = readCachedView<CategorySummaryData>(cacheKey);
    if (cached?.data) {
      setData(cached.data);
      setLoading(false);
    } else {
      setLoading(true);
      setData(null);
    }
    const version = await fetchFinanceVersion();
    if (isCachedViewFresh(cached, version)) return;
    if (!version && cached?.data) return; // offline — cached view stays
    try {
      const range = getDateRange(mode, currentValue);
      let url = "/api/finance/categories/summary";
      if (range) {
        url += `?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`;
      }
      const res = await fetch(url);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Error ${res.status}`);
      }
      const json: CategorySummaryData = await res.json();
      setData(json);
      writeCachedView(cacheKey, json, version);
    } catch (err) {
      console.error("[CategoryExpensesView]", err);
      if (!cached?.data) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, [mode, day, month, year, refreshKey]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCatName.trim();
    if (!name) return;
    setCreatingCat(true);
    setCatError(null);
    try {
      const res = await fetch("/api/finance/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || "فشل إنشاء التصنيف.");
      setNewCatName("");
      setIsAddingCategory(false);
      fetchSummary();
    } catch (err) {
      setCatError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingCat(false);
    }
  };

  const activeCategoriesCount = data?.categories.filter((c) => c.total > 0).length ?? 0;

  return (
    <div className="space-y-3">
      {/* ── Control Card: Date Filters & Period Picker ─────────── */}
      <div className="bg-surface border border-border rounded-2xl p-3.5 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-base">🏷️</span>
            <div>
              <h4 className="text-xs font-black">مصروفات التصنيفات</h4>
              <p className="text-[10px] text-text-muted">عرض المبالغ المصروفة حسب التصنيف والتاريخ</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onManageCategories && (
              <button
                type="button"
                onClick={onManageCategories}
                className="text-[11px] font-bold text-text hover:text-primary bg-surface border border-border px-2 py-1 rounded-xl active:scale-95 transition-all flex items-center gap-1"
                title="إدارة وتعديل أسماء التصنيفات"
              >
                <span>⚙️</span>
                <span>تعديل الأسماء</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsAddingCategory((v) => !v)}
              className="text-[11px] font-bold text-primary bg-primary/10 border border-primary/20 px-2.5 py-1 rounded-xl active:scale-95 transition-all shrink-0"
            >
              {isAddingCategory ? "إلغاء" : "+ تصنيف جديد"}
            </button>
          </div>
        </div>

        {/* Inline Add Category Form */}
        {isAddingCategory && (
          <form onSubmit={handleCreateCategory} className="p-3 bg-bg border border-border rounded-xl space-y-2">
            <p className="text-[11px] font-bold text-text">إضافة تصنيف مصروفات جديد:</p>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="اسم التصنيف (مثل: فواتير، مواصلات...)"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="flex-1 bg-surface border border-border rounded-xl px-3 py-1.5 text-xs text-text focus:outline-none focus:border-primary"
                autoFocus
              />
              <button
                type="submit"
                disabled={creatingCat || !newCatName.trim()}
                className="px-3 py-1.5 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-all disabled:opacity-50 shrink-0"
              >
                {creatingCat ? "جارٍ..." : "إضافة"}
              </button>
            </div>
            {catError && <p className="text-[10px] text-rose-500 font-bold">{catError}</p>}
          </form>
        )}

        {/* Mode Selector Tabs (يوم / شهر / سنة / كل الأوقات) */}
        <div className="grid grid-cols-4 gap-1 bg-bg border border-border p-1 rounded-xl text-center">
          {(
            [
              { id: "day", label: "يوم محدد" },
              { id: "month", label: "شهر محدد" },
              { id: "year", label: "سنة" },
              { id: "all", label: "الكل" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`py-1 text-[11px] font-bold rounded-lg transition-all ${
                mode === m.id ? "bg-primary text-white shadow-xs" : "text-text-muted hover:text-text"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Date / Month / Year Picker */}
        {mode !== "all" && (
          <div className="flex items-center gap-2">
            {mode === "day" && (
              <input
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-xs text-text font-bold focus:outline-none focus:border-primary"
              />
            )}
            {mode === "month" && (
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-xs text-text font-bold focus:outline-none focus:border-primary"
              />
            )}
            {mode === "year" && (
              <input
                type="number"
                min="2000"
                max="2100"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-xs text-text font-bold focus:outline-none focus:border-primary text-center"
              />
            )}
          </div>
        )}

        {/* Quick Date Presets */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none text-[10px]">
          <button
            type="button"
            onClick={() => {
              setMode("day");
              setDay(getTodayString());
            }}
            className="px-2 py-0.5 bg-bg border border-border rounded-lg text-text-muted hover:text-text whitespace-nowrap"
          >
            اليوم
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("month");
              setMonth(getThisMonthString());
            }}
            className="px-2 py-0.5 bg-bg border border-border rounded-lg text-text-muted hover:text-text whitespace-nowrap"
          >
            هذا الشهر
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("year");
              setYear(getThisYearString());
            }}
            className="px-2 py-0.5 bg-bg border border-border rounded-lg text-text-muted hover:text-text whitespace-nowrap"
          >
            هذه السنة
          </button>
          <button
            type="button"
            onClick={() => setMode("all")}
            className="px-2 py-0.5 bg-bg border border-border rounded-lg text-text-muted hover:text-text whitespace-nowrap"
          >
            كل الأوقات
          </button>
        </div>
      </div>

      {/* ── Overview Stat Card ───────────────────────────────── */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-surface border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[10px] text-text-muted font-bold">إجمالي المصروفات للفترة</span>
          <p className="text-lg font-black text-rose-500 mt-1">
            {data ? formatMoney(data.totalExpense) : "—"}
          </p>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[10px] text-text-muted font-bold">التصنيفات المستخدمة</span>
          <p className="text-lg font-black text-text mt-1">
            {activeCategoriesCount} <span className="text-xs font-normal text-text-muted">من {data?.categories.length ?? 0}</span>
          </p>
        </div>
      </div>

      {/* ── Category Cards List ──────────────────────────────── */}
      {loading ? (
        <div className="py-12 text-center text-text-muted text-xs animate-pulse">
          جارٍ تحميل مبالغ التصنيفات...
        </div>
      ) : error ? (
        <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-500 text-xs font-bold text-center">
          {error}
        </div>
      ) : !data || data.categories.length === 0 ? (
        <div className="bg-surface border border-border rounded-2xl p-8 text-center space-y-2">
          <span className="text-4xl block">🏷️</span>
          <p className="text-sm font-bold">لا توجد تصنيفات بعد</p>
          <p className="text-xs text-text-muted">أضف تصنيفك الأول لتتبع مصاريفك بدقة</p>
        </div>
      ) : (
        <div className="space-y-2">
          {data.categories.map((cat) => {
            const isExpanded = expandedCatId === cat._id;
            const hasSpending = cat.total > 0;

            return (
              <div
                key={cat._id}
                className="bg-surface border border-border rounded-2xl overflow-hidden transition-all shadow-2xs"
              >
                {/* Header Row — Click to Expand */}
                <button
                  type="button"
                  onClick={() => setExpandedCatId(isExpanded ? null : cat._id)}
                  className="w-full p-3.5 flex items-center justify-between text-right gap-3 hover:bg-border/10 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black shrink-0 ${
                        hasSpending
                          ? "bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400"
                          : "bg-bg border border-border text-text-muted"
                      }`}
                    >
                      🏷️
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-bold truncate text-text">{cat.name}</h4>
                        {cat._id === "uncategorized" && (
                          <span className="text-[9px] bg-amber-500/15 text-amber-700 dark:text-amber-400 px-1.5 py-0.2 rounded-md font-bold shrink-0">
                            بدون تصنيف
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-text-muted mt-0.5">
                        <span>{cat.count === 0 ? "لا توجد معاملات" : `${cat.count} معاملة`}</span>
                        {hasSpending && (
                          <>
                            <span>•</span>
                            <span className="font-bold text-rose-500/80">{cat.percentage}% من الإجمالي</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Amount & Arrow */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-left">
                      <p
                        className={`text-sm font-black leading-none ${
                          hasSpending ? "text-rose-500" : "text-text-muted/60"
                        }`}
                      >
                        {formatMoney(cat.total)}
                      </p>
                    </div>
                    <span
                      className={`text-text-muted text-xs transition-transform duration-200 ${
                        isExpanded ? "rotate-90" : ""
                      }`}
                    >
                      ‹
                    </span>
                  </div>
                </button>

                {/* Progress bar of percentage */}
                {hasSpending && (
                  <div className="px-3.5 pb-2">
                    <div className="w-full h-1.5 bg-bg rounded-full overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(100, Math.max(2, cat.percentage))}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Expanded Transactions List */}
                {isExpanded && (
                  <div className="bg-bg/60 border-t border-border p-3 space-y-2">
                    {cat.transactions.length === 0 ? (
                      <p className="text-[11px] text-text-muted text-center py-2">
                        لا توجد مصروفات مسجلة لهذا التصنيف في التاريخ المحدد.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-bold text-text-muted">
                          معاملات هذا التصنيف ({cat.transactions.length}):
                        </p>
                        {cat.transactions.map((tx) => {
                          const walletObj =
                            typeof tx.walletId === "object" && tx.walletId ? tx.walletId : null;
                          return (
                            <div
                              key={tx._id}
                              className="bg-surface border border-border/80 rounded-xl p-2.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-black text-rose-500">
                                    - {formatMoney(tx.amount)}
                                  </span>
                                  {walletObj && (
                                    <span className="text-[9px] bg-bg px-1.5 py-0.5 rounded border border-border text-text-muted truncate">
                                      💳 {walletObj.name}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 text-[10px] text-text-muted">
                                  <span>
                                    {new Date(tx.date).toLocaleDateString("ar-EG", {
                                      year: "numeric",
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </span>
                                  {tx.notes && (
                                    <span className="truncate max-w-[150px]">• {tx.notes}</span>
                                  )}
                                </div>
                              </div>

                              {/* Edit & Delete actions */}
                              <div className="flex items-center gap-1 shrink-0">
                                {onEditTransaction && (
                                  <button
                                    type="button"
                                    onClick={() => onEditTransaction(tx)}
                                    className="p-1 text-text-muted hover:text-amber-500 hover:bg-amber-500/10 rounded-lg transition-colors text-xs"
                                    title="تعديل المعاملة"
                                  >
                                    ✏️
                                  </button>
                                )}
                                {onDeleteTransaction && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTransaction(tx._id)}
                                    className="p-1 text-text-muted hover:text-rose-500 hover:bg-rose-500/10 rounded-lg transition-colors text-xs"
                                    title="حذف المعاملة"
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
