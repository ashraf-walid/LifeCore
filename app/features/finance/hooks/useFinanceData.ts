"use client";

// app/features/finance/hooks/useFinanceData.ts
//
// Client-side session cache for finance data.
//
// Strategy:
//   - "Static" data (wallets / products / persons / categories) depends on
//     neither the scope nor the month, so it lives in ONE shared bucket
//     (finance_core_v2) and is fetched once.
//   - The "summary" DOES depend on the browsed month, so every month keeps its
//     own bucket (finance_summary_v2_{month}). Browsing months re-reads/fetches
//     only the summary — no list ever flashes a skeleton.
//   - Transactions DO depend on the scope, so each scope keeps its own bucket
//     (finance_tx_v2_{scope}). Switching scope only re-reads/fetches the
//     transactions — the cards never re-load or flash a skeleton.
//   - After any mutation (add/delete transaction, wallet, product, person):
//     caller invokes `invalidate()` which silently re-fetches (refreshing=true)
//     WITHOUT flipping `loading`, so lists stay visible instead of reverting
//     to a loading state.
//   - Cache is session-scoped (sessionStorage): closing the tab or opening a
//     new tab starts fresh. No stale data leaks across sessions.

import { useState, useEffect, useCallback, useRef } from "react";
import type {
  FinanceSummaryData,
  ClientWallet,
  ClientTransaction,
  ClientProduct,
  ClientFinancePerson,
  ClientCategory,
} from "@/features/finance/client-types";

// ── Scope ──────────────────────────────────────────────────────────────────
/** Business / personal split selector used across the finance page. */
export type ScopeFilter = "all" | "business" | "personal";

const SCOPE_VALUES: ScopeFilter[] = ["all", "business", "personal"];

/** localStorage key that persists the user's scope choice across sessions. */
export const SCOPE_STORAGE_KEY = "finance_scope_v1";

/** Reads the persisted scope choice (falls back to "all"). */
export function readStoredScope(): ScopeFilter {
  try {
    const raw = localStorage.getItem(SCOPE_STORAGE_KEY);
    if (raw === "business" || raw === "personal" || raw === "all") return raw;
  } catch {
    // ignore
  }
  return "all";
}

/** Appends the scope query param (omitted for "all") to an existing query. */
export function scopeQuery(scope: ScopeFilter): string {
  return scope === "all" ? "" : `scope=${scope}`;
}

// ── Cache config ───────────────────────────────────────────────────────────
// Static (scope- AND month-independent) data shares a single bucket.
const CORE_KEY = "finance_core_v2";
// The month-scoped summary keeps one bucket per browsed month, so changing the
// month re-fetches only the summary — wallets/products/persons/categories stay
// cached and every list stays on screen.
const SUMMARY_KEY_PREFIX = "finance_summary_v2_";
const TX_KEY_PREFIX = "finance_tx_v2_";
const LEGACY_KEY_PREFIX = "finance_data_v1";
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes — balance freshness vs. speed
const BG_REFRESH_MS = 60 * 1000; // silently refresh a cached bucket after 1 minute

interface CoreCache {
  ts: number;
  wallets: ClientWallet[];
  products: ClientProduct[];
  persons: ClientFinancePerson[];
  categories: ClientCategory[];
}

interface SummaryCache {
  ts: number;
  summary: FinanceSummaryData;
}

interface TxCache {
  ts: number;
  transactions: ClientTransaction[];
  total: number;
}

function txKeyFor(scope: ScopeFilter): string {
  return `${TX_KEY_PREFIX}${scope}`;
}

/** Bucket key for the summary of a given month (null = the current month). */
function summaryKeyFor(month: string | null): string {
  return `${SUMMARY_KEY_PREFIX}${month ?? "current"}`;
}

// ── Helpers ────────────────────────────────────────────────────────────────
function readCore(): CoreCache | null {
  try {
    const raw = sessionStorage.getItem(CORE_KEY);
    if (!raw) return null;
    const parsed: CoreCache = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) {
      sessionStorage.removeItem(CORE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCore(data: Omit<CoreCache, "ts">) {
  try {
    sessionStorage.setItem(CORE_KEY, JSON.stringify({ ...data, ts: Date.now() }));
  } catch {
    // sessionStorage full or unavailable — fail silently, data still in state
  }
}

function readTx(scope: ScopeFilter): TxCache | null {
  try {
    const raw = sessionStorage.getItem(txKeyFor(scope));
    if (!raw) return null;
    const parsed: TxCache = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) {
      sessionStorage.removeItem(txKeyFor(scope));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeTx(scope: ScopeFilter, data: { transactions: ClientTransaction[]; total: number }) {
  try {
    sessionStorage.setItem(txKeyFor(scope), JSON.stringify({ ...data, ts: Date.now() }));
  } catch {
    // ignore
  }
}

function readSummary(key: string): SummaryCache | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed: SummaryCache = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) {
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSummary(key: string, summary: FinanceSummaryData) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ ts: Date.now(), summary }));
  } catch {
    // ignore
  }
}

/** Removes buckets written by the previous (v1) cache layout. */
function cleanupLegacy() {
  try {
    for (const s of SCOPE_VALUES) sessionStorage.removeItem(`${LEGACY_KEY_PREFIX}_${s}`);
    sessionStorage.removeItem(LEGACY_KEY_PREFIX);
  } catch {
    // ignore
  }
}

export function clearFinanceCache() {
  try {
    // Purge every bucket: core, one summary bucket per browsed month, and tx.
    const stale: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (
        key &&
        (key.startsWith(CORE_KEY) ||
          key.startsWith(SUMMARY_KEY_PREFIX) ||
          key.startsWith(TX_KEY_PREFIX))
      ) {
        stale.push(key);
      }
    }
    for (const key of stale) sessionStorage.removeItem(key);
    cleanupLegacy();
  } catch {
    // ignore
  }
}

// ── Main hook ──────────────────────────────────────────────────────────────
export interface UseFinanceDataReturn {
  summary: FinanceSummaryData | null;
  wallets: ClientWallet[];
  transactions: ClientTransaction[];
  products: ClientProduct[];
  persons: ClientFinancePerson[];
  categories: ClientCategory[];
  /** true only on the very first network fetch — cache hits show false immediately */
  loading: boolean;
  /** true when a background refresh is in progress (data already visible) */
  refreshing: boolean;
  /** Silently re-fetches all data. Call after any mutation. */
  invalidate: () => Promise<void>;
  /** Load the next 20 older transactions and append them to the list. */
  loadMoreTransactions: () => Promise<void>;
  /** True if there are more transactions to load from the server. */
  txHasMore: boolean;
  /** True while a load-more request is in flight. */
  txLoadingMore: boolean;
  /** True while the current scope's transaction list is being fetched. */
  txLoading: boolean;
}

export function useFinanceData(
  enabled: boolean,
  scope: ScopeFilter = "all",
  month: string | null = null
): UseFinanceDataReturn {
  const [summary, setSummary] = useState<FinanceSummaryData | null>(null);
  const [wallets, setWallets] = useState<ClientWallet[]>([]);
  const [products, setProducts] = useState<ClientProduct[]>([]);
  const [persons, setPersons] = useState<ClientFinancePerson[]>([]);
  const [categories, setCategories] = useState<ClientCategory[]>([]);
  const [transactions, setTransactions] = useState<ClientTransaction[]>([]);
  const [txTotal, setTxTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [txLoadingMore, setTxLoadingMore] = useState(false);
  const [txLoading, setTxLoading] = useState(false);

  const coreLoaded = useRef(false);
  const lastSummaryMonth = useRef<string | null | undefined>(undefined);
  const lastTxScope = useRef<ScopeFilter | null>(null);
  // The month / scope the user asked for most recently, updated synchronously
  // *before* each request starts. A response that comes back after the user has
  // moved on must not overwrite the newer one — it is still cached, just not
  // rendered.
  const latestMonthRef = useRef<string | null>(month);
  const latestScopeRef = useRef<ScopeFilter>(scope);
  const txLenRef = useRef(0);
  const txTotalRef = useRef(0);
  const refreshCount = useRef(0);

  const beginRefresh = useCallback(() => {
    refreshCount.current += 1;
    setRefreshing(true);
  }, []);
  const endRefresh = useCallback(() => {
    refreshCount.current = Math.max(0, refreshCount.current - 1);
    if (refreshCount.current === 0) setRefreshing(false);
  }, []);

  const applyStatic = useCallback((data: Omit<CoreCache, "ts">) => {
    if (Array.isArray(data.wallets)) setWallets(data.wallets);
    if (Array.isArray(data.products)) setProducts(data.products);
    if (Array.isArray(data.persons)) setPersons(data.persons);
    if (Array.isArray(data.categories)) setCategories(data.categories);
  }, []);

  const applyTx = useCallback((data: { transactions: ClientTransaction[]; total: number }) => {
    setTransactions(data.transactions);
    setTxTotal(data.total);
    txLenRef.current = data.transactions.length;
    txTotalRef.current = data.total;
  }, []);

  // Static data (scope- and month-independent) — wallets / products / persons / categories.
  const fetchStatic = useCallback(
    async (background = false) => {
      if (background) beginRefresh();
      else setLoading(true);

      try {
        const [walRes, prodRes, perRes, catRes] = await Promise.all([
          fetch("/api/finance/wallets").then((r) => (r.ok ? r.json() : [])),
          fetch("/api/finance/products").then((r) => (r.ok ? r.json() : [])),
          fetch("/api/finance/persons").then((r) => (r.ok ? r.json() : [])),
          fetch("/api/finance/categories").then((r) => (r.ok ? r.json() : [])),
        ]);

        const core: Omit<CoreCache, "ts"> = {
          wallets: Array.isArray(walRes) ? walRes : [],
          products: Array.isArray(prodRes) ? prodRes : [],
          persons: Array.isArray(perRes) ? perRes : [],
          categories: Array.isArray(catRes) ? catRes : [],
        };

        applyStatic(core);
        writeCore(core);
      } catch (err) {
        console.error("[useFinanceData] static fetch error:", err);
      } finally {
        setLoading(false);
        if (background) endRefresh();
      }
    },
    [applyStatic, beginRefresh, endRefresh]
  );

  // Month-scoped summary — the only payload that changes when browsing months.
  // It deliberately never touches `loading` so no other list flashes a skeleton.
  const fetchSummary = useCallback(
    async (monthKey: string | null, background = false) => {
      if (background) beginRefresh();

      try {
        const url = monthKey
          ? `/api/finance/summary?month=${encodeURIComponent(monthKey)}`
          : "/api/finance/summary";
        const res = await fetch(url);
        const json = res.ok ? await res.json() : null;
        if (json) {
          // Cache every response, but only show the month the user is still on.
          writeSummary(summaryKeyFor(monthKey), json);
          if (monthKey === latestMonthRef.current) setSummary(json);
        }
      } catch (err) {
        console.error("[useFinanceData] summary fetch error:", err);
      } finally {
        if (background) endRefresh();
      }
    },
    [beginRefresh, endRefresh]
  );

  // Transactions for a single scope.
  const fetchTx = useCallback(
    async (s: ScopeFilter, background = false) => {
      if (background) beginRefresh();
      else setTxLoading(true);

      try {
        const qs = scopeQuery(s);
        const res = await fetch(`/api/finance/transactions?limit=50${qs ? `&${qs}` : ""}`);
        const json = res.ok ? await res.json() : { transactions: [] };
        const txs: ClientTransaction[] = json.transactions ?? [];
        const total = json.pagination?.total ?? txs.length;
        // Cache every response, but only render it if this scope is still the
        // one on screen (the user may have switched while it was in flight).
        writeTx(s, { transactions: txs, total });
        if (s === latestScopeRef.current) applyTx({ transactions: txs, total });
      } catch (err) {
        console.error("[useFinanceData] tx fetch error:", err);
      } finally {
        if (background) endRefresh();
        else if (s === latestScopeRef.current) setTxLoading(false);
      }
    },
    [applyTx, beginRefresh, endRefresh]
  );

  // ── Load static data once ───────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    cleanupLegacy();

    if (coreLoaded.current) return;
    coreLoaded.current = true;

    void (async () => {
      const cached = readCore();
      if (cached) {
        // Serve from cache instantly — no loading state shown.
        applyStatic(cached);
        setLoading(false);
        if (Date.now() - cached.ts > BG_REFRESH_MS) fetchStatic(true);
      } else {
        fetchStatic(false);
      }
    })();
  }, [enabled, applyStatic, fetchStatic]);

  // ── Load the summary for the browsed month ──────────────────
  // The only payload that follows `month`. It never flips `loading`, so the
  // wallets / products / persons / transactions lists stay exactly as they are.
  useEffect(() => {
    if (!enabled) return;
    // Record the requested month before anything is awaited, so a slower reply
    // for a previously browsed month can never win the race.
    latestMonthRef.current = month;
    if (lastSummaryMonth.current === month) return;
    // The very first summary has nothing to keep on screen — don't claim a
    // "refreshing" state before any data has ever been shown.
    const firstLoad = lastSummaryMonth.current === undefined;
    lastSummaryMonth.current = month;

    void (async () => {
      const cached = readSummary(summaryKeyFor(month));
      if (cached) {
        setSummary(cached.summary);
        if (Date.now() - cached.ts > BG_REFRESH_MS) fetchSummary(month, true);
      } else {
        // Keep the previous month's figures until the new ones arrive, with the
        // header "تحديث..." hint — no skeleton flash on month change.
        fetchSummary(month, !firstLoad);
      }
    })();
  }, [enabled, month, fetchSummary]);

  // ── Load transactions whenever the scope changes ────────────
  useEffect(() => {
    if (!enabled) return;
    // Same race protection: the requested scope is recorded before the request.
    latestScopeRef.current = scope;
    if (lastTxScope.current === scope) return;
    lastTxScope.current = scope;

    void (async () => {
      const cached = readTx(scope);
      if (cached) {
        applyTx(cached);
        setTxLoading(false);
        if (Date.now() - cached.ts > BG_REFRESH_MS) fetchTx(scope, true);
      } else {
        // Nothing cached for this scope: drop the previous scope's rows right
        // away so they never appear under the newly selected scope.
        setTransactions([]);
        setTxTotal(0);
        txLenRef.current = 0;
        txTotalRef.current = 0;
        fetchTx(scope, false);
      }
    })();
  }, [enabled, scope, applyTx, fetchTx]);

  // ── loadMoreTransactions: append next page ─────────────────
  const loadMoreTransactions = useCallback(async () => {
    if (txLoadingMore) return;
    // Snapshot the scope this page belongs to — the list it appends to must be
    // the same one that is on screen when the response lands.
    const s = scope;
    setTxLoadingMore(true);
    try {
      const qs = scopeQuery(s);
      const res = await fetch(`/api/finance/transactions?limit=20&skip=${txLenRef.current}${qs ? `&${qs}` : ""}`);
      if (!res.ok) return;
      // Scope switched while this page was in flight — drop the result.
      if (s !== latestScopeRef.current) return;
      const json = await res.json();
      const newTxs: ClientTransaction[] = json.transactions ?? [];
      const total = json.pagination?.total ?? txTotalRef.current;
      setTransactions((prev) => {
        const merged = [...prev, ...newTxs];
        txLenRef.current = merged.length;
        writeTx(s, { transactions: merged, total });
        return merged;
      });
      txTotalRef.current = total;
      setTxTotal(total);
    } catch {
      // silent
    } finally {
      setTxLoadingMore(false);
    }
  }, [txLoadingMore, scope]);

  // ── invalidate: silent re-fetch (keeps lists visible) ──────
  const invalidate = useCallback(async () => {
    // Data changed, so the cached buckets of the *other* scopes / months are
    // stale too — drop them so switching scope or month refetches instead of
    // showing pre-mutation rows. The current buckets are re-fetched below.
    try {
      const keepSummary = summaryKeyFor(month);
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith(SUMMARY_KEY_PREFIX) && key !== keepSummary) {
          sessionStorage.removeItem(key);
        }
      }
      for (const s of SCOPE_VALUES) {
        if (s !== scope) sessionStorage.removeItem(txKeyFor(s));
      }
    } catch {
      // storage unavailable — nothing to purge
    }
    await Promise.all([fetchStatic(true), fetchSummary(month, true), fetchTx(scope, true)]);
  }, [fetchStatic, fetchSummary, fetchTx, scope, month]);

  const txHasMore = transactions.length < txTotal;

  return {
    summary,
    wallets,
    transactions,
    products,
    persons,
    categories,
    loading,
    refreshing,
    invalidate,
    loadMoreTransactions,
    txHasMore,
    txLoadingMore,
    txLoading,
  };
}
