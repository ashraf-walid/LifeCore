"use client";

// app/features/finance/hooks/useFinanceData.ts
//
// Client-side session cache for finance data.
//
// Strategy:
//   - On first load: fetch all 6 endpoints in parallel, store results in
//     sessionStorage with a timestamp.
//   - On subsequent navigations back to /finance (same browser tab):
//     serve data from cache instantly — no network round-trip — as long as
//     the cache is fresh (< CACHE_TTL_MS).
//   - After any mutation (add/delete transaction, wallet, product, person):
//     caller invokes `invalidate()` which clears the cache and re-fetches,
//     so the user always sees the latest numbers after their own action.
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
const CACHE_KEY = "finance_data_v1";
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes — balance freshness vs. speed

/** Each scope keeps its own cache bucket so switching is instant and correct. */
function cacheKeyFor(scope: ScopeFilter): string {
  return `${CACHE_KEY}_${scope}`;
}

interface FinanceCache {
  ts: number;
  summary: FinanceSummaryData | null;
  wallets: ClientWallet[];
  transactions: ClientTransaction[];
  products: ClientProduct[];
  persons: ClientFinancePerson[];
  categories: ClientCategory[];
}

// ── Helpers ────────────────────────────────────────────────────────────────
function readCache(scope: ScopeFilter): FinanceCache | null {
  const key = cacheKeyFor(scope);
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed: FinanceCache = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) {
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(scope: ScopeFilter, data: Omit<FinanceCache, "ts">) {
  try {
    sessionStorage.setItem(cacheKeyFor(scope), JSON.stringify({ ...data, ts: Date.now() }));
  } catch {
    // sessionStorage full or unavailable — fail silently, data still in state
  }
}

export function clearFinanceCache() {
  try {
    for (const s of SCOPE_VALUES) sessionStorage.removeItem(cacheKeyFor(s));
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
  /** true only on the very first network fetch — cached loads show false immediately */
  loading: boolean;
  /** true when a background refresh is in progress (data already visible) */
  refreshing: boolean;
  /** Clears cache and re-fetches all data. Call after any mutation. */
  invalidate: () => Promise<void>;
  /** Load the next 20 older transactions and append them to the list. */
  loadMoreTransactions: () => Promise<void>;
  /** True if there are more transactions to load from the server. */
  txHasMore: boolean;
  /** True while a load-more request is in flight. */
  txLoadingMore: boolean;
}

export function useFinanceData(enabled: boolean, scope: ScopeFilter = "all"): UseFinanceDataReturn {
  const [summary, setSummary] = useState<FinanceSummaryData | null>(null);
  const [wallets, setWallets] = useState<ClientWallet[]>([]);
  const [transactions, setTransactions] = useState<ClientTransaction[]>([]);
  const [products, setProducts] = useState<ClientProduct[]>([]);
  const [persons, setPersons] = useState<ClientFinancePerson[]>([]);
  const [categories, setCategories] = useState<ClientCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasFetched = useRef(false);
  const lastScope = useRef<ScopeFilter | null>(null);
  const [txTotal, setTxTotal] = useState(0);
  const [txLoadingMore, setTxLoadingMore] = useState(false);

  const applyData = useCallback((data: Omit<FinanceCache, "ts">) => {
    if (data.summary) setSummary(data.summary);
    if (Array.isArray(data.wallets)) setWallets(data.wallets);
    if (Array.isArray(data.transactions)) setTransactions(data.transactions);
    if (Array.isArray(data.products)) setProducts(data.products);
    if (Array.isArray(data.persons)) setPersons(data.persons);
    if (Array.isArray(data.categories)) setCategories(data.categories);
  }, []);

  const fetchAll = useCallback(async (background = false) => {
    if (background) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const qs = scopeQuery(scope);
      const [sumRes, walRes, txRes, prodRes, perRes, catRes] = await Promise.all([
        fetch(`/api/finance/summary${qs ? `?${qs}` : ""}`).then((r) => (r.ok ? r.json() : null)),
        fetch("/api/finance/wallets").then((r) => (r.ok ? r.json() : [])),
        fetch(`/api/finance/transactions?limit=50${qs ? `&${qs}` : ""}`).then((r) => (r.ok ? r.json() : { transactions: [] })),
        fetch("/api/finance/products").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/finance/persons").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/finance/categories").then((r) => (r.ok ? r.json() : [])),
      ]);

      const fresh: Omit<FinanceCache, "ts"> = {
        summary: sumRes ?? null,
        wallets: Array.isArray(walRes) ? walRes : [],
        transactions: txRes?.transactions ?? [],
        products: Array.isArray(prodRes) ? prodRes : [],
        persons: Array.isArray(perRes) ? perRes : [],
        categories: Array.isArray(catRes) ? catRes : [],
      };

      applyData(fresh);
      writeCache(scope, fresh);
      setTxTotal(txRes?.pagination?.total ?? fresh.transactions.length);
    } catch (err) {
      console.error("[useFinanceData] fetch error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyData, scope]);

  // ── Load on enable and whenever the scope changes ───────────
  useEffect(() => {
    if (!enabled) return;
    // Skip if already loaded for this exact scope.
    if (lastScope.current === scope && hasFetched.current) return;
    lastScope.current = scope;
    hasFetched.current = true;

    const cached = readCache(scope);
    if (cached) {
      // Serve from cache instantly — no loading state shown
      applyData(cached);
      setLoading(false);
      // Optionally: silently refresh in background if cache is older than 1 min
      if (Date.now() - cached.ts > 60_000) {
        fetchAll(/* background */ true);
      }
    } else {
      fetchAll(false);
    }
  }, [enabled, scope, applyData, fetchAll]);

  // ── loadMoreTransactions: append next page ─────────────────
  const loadMoreTransactions = useCallback(async () => {
    if (txLoadingMore) return;
    setTxLoadingMore(true);
    try {
      const qs = scopeQuery(scope);
      const res = await fetch(`/api/finance/transactions?limit=20&skip=${transactions.length}${qs ? `&${qs}` : ""}`);
      if (!res.ok) return;
      const json = await res.json();
      const newTxs: ClientTransaction[] = json.transactions ?? [];
      setTransactions((prev) => [...prev, ...newTxs]);
      setTxTotal(json.pagination?.total ?? txTotal);
    } catch { /* silent */ }
    finally { setTxLoadingMore(false); }
  }, [txLoadingMore, transactions.length, txTotal, scope]);

  // ── invalidate: clear cache + re-fetch ─────────────────────
  const invalidate = useCallback(async () => {
    clearFinanceCache();
    setTxTotal(0);
    hasFetched.current = false;
    await fetchAll(false);
    hasFetched.current = true;
    lastScope.current = scope;
  }, [fetchAll, scope]);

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
  };
}
