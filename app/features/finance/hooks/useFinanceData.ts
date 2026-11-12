"use client";

// app/features/finance/hooks/useFinanceData.ts
//
// Client-side session cache for finance data.
//
// Strategy:
//   - "Core" data (summary / wallets / products / persons / categories) does
//     NOT depend on the selected scope, so it lives in ONE shared bucket
//     (finance_core_v2) and is fetched once.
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
const CORE_KEY = "finance_core_v2";
const TX_KEY_PREFIX = "finance_tx_v2_";
const LEGACY_KEY_PREFIX = "finance_data_v1";
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes — balance freshness vs. speed
const BG_REFRESH_MS = 60 * 1000; // silently refresh a cached bucket after 1 minute

interface CoreCache {
  ts: number;
  summary: FinanceSummaryData | null;
  wallets: ClientWallet[];
  products: ClientProduct[];
  persons: ClientFinancePerson[];
  categories: ClientCategory[];
}

interface TxCache {
  ts: number;
  transactions: ClientTransaction[];
  total: number;
}

function txKeyFor(scope: ScopeFilter): string {
  return `${TX_KEY_PREFIX}${scope}`;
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
    sessionStorage.removeItem(CORE_KEY);
    for (const s of SCOPE_VALUES) sessionStorage.removeItem(txKeyFor(s));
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

export function useFinanceData(enabled: boolean, scope: ScopeFilter = "all"): UseFinanceDataReturn {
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
  const lastTxScope = useRef<ScopeFilter | null>(null);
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

  const applyCore = useCallback(
    (data: Omit<CoreCache, "ts">) => {
      if (data.summary) setSummary(data.summary);
      if (Array.isArray(data.wallets)) setWallets(data.wallets);
      if (Array.isArray(data.products)) setProducts(data.products);
      if (Array.isArray(data.persons)) setPersons(data.persons);
      if (Array.isArray(data.categories)) setCategories(data.categories);
    },
    []
  );

  const applyTx = useCallback((data: { transactions: ClientTransaction[]; total: number }) => {
    setTransactions(data.transactions);
    setTxTotal(data.total);
    txLenRef.current = data.transactions.length;
    txTotalRef.current = data.total;
  }, []);

  // Core (scope-independent) data — summary / wallets / products / persons / categories.
  const fetchCore = useCallback(
    async (background = false) => {
      if (background) beginRefresh();
      else setLoading(true);

      try {
        const [sumRes, walRes, prodRes, perRes, catRes] = await Promise.all([
          fetch("/api/finance/summary").then((r) => (r.ok ? r.json() : null)),
          fetch("/api/finance/wallets").then((r) => (r.ok ? r.json() : [])),
          fetch("/api/finance/products").then((r) => (r.ok ? r.json() : [])),
          fetch("/api/finance/persons").then((r) => (r.ok ? r.json() : [])),
          fetch("/api/finance/categories").then((r) => (r.ok ? r.json() : [])),
        ]);

        const core: Omit<CoreCache, "ts"> = {
          summary: sumRes ?? null,
          wallets: Array.isArray(walRes) ? walRes : [],
          products: Array.isArray(prodRes) ? prodRes : [],
          persons: Array.isArray(perRes) ? perRes : [],
          categories: Array.isArray(catRes) ? catRes : [],
        };

        applyCore(core);
        writeCore(core);
      } catch (err) {
        console.error("[useFinanceData] core fetch error:", err);
      } finally {
        setLoading(false);
        if (background) endRefresh();
      }
    },
    [applyCore, beginRefresh, endRefresh]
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
        applyTx({ transactions: txs, total });
        writeTx(s, { transactions: txs, total });
      } catch (err) {
        console.error("[useFinanceData] tx fetch error:", err);
      } finally {
        if (background) endRefresh();
        else setTxLoading(false);
      }
    },
    [applyTx, beginRefresh, endRefresh]
  );

  // ── Load core data once ─────────────────────────────────────
  useEffect(() => {
    if (!enabled) return;
    cleanupLegacy();

    if (coreLoaded.current) return;
    coreLoaded.current = true;

    void (async () => {
      const cached = readCore();
      if (cached) {
        // Serve from cache instantly — no loading state shown.
        applyCore(cached);
        setLoading(false);
        if (Date.now() - cached.ts > BG_REFRESH_MS) fetchCore(true);
      } else {
        fetchCore(false);
      }
    })();
  }, [enabled, applyCore, fetchCore]);

  // ── Load transactions whenever the scope changes ────────────
  useEffect(() => {
    if (!enabled) return;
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
    setTxLoadingMore(true);
    try {
      const qs = scopeQuery(scope);
      const res = await fetch(`/api/finance/transactions?limit=20&skip=${txLenRef.current}${qs ? `&${qs}` : ""}`);
      if (!res.ok) return;
      const json = await res.json();
      const newTxs: ClientTransaction[] = json.transactions ?? [];
      const total = json.pagination?.total ?? txTotalRef.current;
      setTransactions((prev) => {
        const merged = [...prev, ...newTxs];
        txLenRef.current = merged.length;
        writeTx(scope, { transactions: merged, total });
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
    // Data changed, so the cached transaction buckets of the *other* scopes
    // are stale too — drop them so switching scope refetches instead of
    // showing pre-mutation rows.
    try {
      for (const s of SCOPE_VALUES) {
        if (s !== scope) sessionStorage.removeItem(txKeyFor(s));
      }
    } catch {
      // storage unavailable — nothing to purge
    }
    await Promise.all([fetchCore(true), fetchTx(scope, true)]);
  }, [fetchCore, fetchTx, scope]);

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
