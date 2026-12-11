"use client";

// app/features/finance/components/ExpenseTotalCard.tsx
// Total of expenses for a chosen day or month, plus the full list of that
// period's transactions.
//
// Both the total and the list come from the server for the selected period,
// because the page's own list only holds the latest transactions (so an
// expense with an old date would be counted in a total but missing from it).

import { useEffect, useRef, useState } from "react";
import { formatMoney } from "@/features/finance/utils";
import type { ClientTransaction } from "@/features/finance/client-types";
import type { ScopeFilter } from "@/features/finance/hooks/useFinanceData";
import {
  fetchFinanceVersion,
  isCachedViewFresh,
  readCachedView,
  scopeQuery,
  writeCachedView,
} from "@/features/finance/hooks/useFinanceData";

type Mode = "day" | "month";

interface ExpenseSummary {
  expense: { total: number; count: number };
  withdrawal: { total: number; count: number };
}

/** What the card reports to the page about the selected period's list. */
export interface ExpenseListView {
  items: ClientTransaction[];
  loading: boolean;
}

interface Props {
  /** Pass the transactions array so everything refreshes after add/delete. */
  refreshKey?: unknown;
  /** Receives the period's transactions (null = unavailable/unmounted). */
  onListChange?: (view: ExpenseListView | null) => void;
  /** Business/personal split — filters the totals and the period's list. */
  scope?: ScopeFilter;
}

const pad = (n: number) => String(n).padStart(2, "0");

function todayValue() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function monthValue() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** Local-time boundaries, so "a day/month" matches the user's own calendar. */
function getRange(mode: Mode, value: string): { from: string; to: string } | null {
  const parts = value.split("-").map(Number);
  if (mode === "day") {
    const [y, m, d] = parts;
    if (!y || !m || !d) return null;
    return {
      from: new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(),
      to: new Date(y, m - 1, d, 23, 59, 59, 999).toISOString(),
    };
  }
  const [y, m] = parts;
  if (!y || !m) return null;
  return {
    from: new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString(),
    to: new Date(y, m, 0, 23, 59, 59, 999).toISOString(), // day 0 = last day of month
  };
}

/** Fetches every page of one transaction type within the range. */
async function fetchAllOfType(
  type: "expense" | "withdrawal",
  range: { from: string; to: string },
  scope: ScopeFilter,
  signal: AbortSignal
): Promise<ClientTransaction[]> {
  const all: ClientTransaction[] = [];
  const sq = scopeQuery(scope);
  for (let page = 1; page <= 10; page++) {
    const url =
      `/api/finance/transactions?type=${type}` +
      `&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}` +
      (sq ? `&${sq}` : "") +
      `&limit=200&page=${page}`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`transactions ${type}: ${res.status}`);
    const json = await res.json();
    all.push(...(json.transactions ?? []));
    if (page >= (json.pagination?.pages ?? 1)) break;
  }
  return all;
}

export default function ExpenseTotalCard({ refreshKey, onListChange, scope = "all" }: Props) {
  const [mode, setMode] = useState<Mode>("day");
  const [day, setDay] = useState(todayValue());
  const [month, setMonth] = useState(monthValue());
  const [data, setData] = useState<ExpenseSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  // Keep the latest callback in a ref so an unstable function can't cause refetch loops.
  const cbRef = useRef(onListChange);
  useEffect(() => {
    cbRef.current = onListChange;
  });

  // When the card disappears (filter changed), release the page back to its own list.
  useEffect(() => {
    return () => cbRef.current?.(null);
  }, []);

  const value = mode === "day" ? day : month;

  useEffect(() => {
    const range = getRange(mode, value);
    if (!range) return;

    const ctrl = new AbortController();
    setFailed(false);
    // Persistent, version-gated cache per period+scope: returning to this
    // card renders the total and its list instantly, with no download
    // while the dataset is unchanged.
    const cacheKey = `expenses_${mode}_${value}_${scope}`;
    const cached = readCachedView<{ summary: ExpenseSummary; items: ClientTransaction[] }>(cacheKey);
    if (cached?.data) {
      setData(cached.data.summary);
      setLoading(false);
      cbRef.current?.({ items: cached.data.items, loading: false });
    } else {
      setLoading(true);
      cbRef.current?.({ items: [], loading: true });
    }

    void (async () => {
    const version = await fetchFinanceVersion();
    if (ctrl.signal.aborted) return;
    if (isCachedViewFresh(cached, version)) return; // unchanged — no download
    if (!version && cached?.data) return; // offline — cached view stays
    const summaryReq = fetch(
      `/api/finance/expenses/summary?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}${scope === "all" ? "" : `&scope=${scope}`
      }`,
      { signal: ctrl.signal }
    ).then((r) => (r.ok ? (r.json() as Promise<ExpenseSummary>) : Promise.reject(new Error(`summary: ${r.status}`))));

    Promise.all([
      summaryReq,
      fetchAllOfType("expense", range, scope, ctrl.signal),
      fetchAllOfType("withdrawal", range, scope, ctrl.signal),
    ])
      .then(([summary, expenses, withdrawals]) => {
        if (ctrl.signal.aborted) return;
        const merged = [...expenses, ...withdrawals].sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );
        setData(summary);
        cbRef.current?.({ items: merged, loading: false });
        writeCachedView(cacheKey, { summary, items: merged }, version);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        console.error("[ExpenseTotalCard]", err);
        if (!cached?.data) {
          setFailed(true);
          cbRef.current?.(null); // fall back to the page's own list
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    })();

    return () => ctrl.abort();
  }, [mode, value, refreshKey, scope]);

  return (
    <div className="bg-surface border border-border rounded-2xl p-3.5 space-y-3 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-black flex items-center gap-1.5">
          <span>📉</span>
          <span>إجمالي المصروفات</span>
        </h4>
        <div className="flex gap-1 bg-bg border border-border p-0.5 rounded-xl">
          {(["day", "month"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all ${mode === m ? "bg-primary text-white" : "text-text-muted"
                }`}
            >
              {m === "day" ? "يوم" : "شهر"}
            </button>
          ))}
        </div>
      </div>

      <input
        type={mode === "day" ? "date" : "month"}
        value={value}
        onChange={(e) => (mode === "day" ? setDay(e.target.value) : setMonth(e.target.value))}
        className="w-full bg-bg border border-border rounded-xl px-3 py-2 text-xs text-text focus:outline-none focus:border-primary"
      />

      {failed ? (
        <p className="text-xs text-rose-500 font-bold">تعذّر تحميل بيانات هذه الفترة.</p>
      ) : (
        <div className={`transition-opacity ${loading ? "opacity-50" : ""}`}>
          <p className="text-2xl font-black text-rose-500 leading-none tracking-tight">
            {data ? formatMoney(data.expense.total) : "—"}
          </p>
          {data && (
            <p className="text-[11px] text-text-muted mt-1.5">
              {data.expense.count === 0
                ? "لا توجد مصروفات في هذه الفترة"
                : `${data.expense.count} معاملة مصروف`}
            </p>
          )}
          {data && data.withdrawal.total > 0 && (
            <p className="text-[10px] text-text-muted mt-1 pt-1.5 border-t border-border/50">
              سحب نقدي في نفس الفترة (غير محسوب ضمن المصروفات): {formatMoney(data.withdrawal.total)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}