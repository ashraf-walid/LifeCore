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

// ── Cache config ───────────────────────────────────────────────────────────
const CACHE_KEY = "finance_data_v1";
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes — balance freshness vs. speed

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
function readCache(): FinanceCache | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: FinanceCache = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) {
      sessionStorage.removeItem(CACHE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(data: Omit<FinanceCache, "ts">) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ...data, ts: Date.now() }));
  } catch {
    // sessionStorage full or unavailable — fail silently, data still in state
  }
}

export function clearFinanceCache() {
  try {
    sessionStorage.removeItem(CACHE_KEY);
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

export function useFinanceData(enabled: boolean): UseFinanceDataReturn {
  const [summary, setSummary]           = useState<FinanceSummaryData | null>(null);
  const [wallets, setWallets]           = useState<ClientWallet[]>([]);
  const [transactions, setTransactions] = useState<ClientTransaction[]>([]);
  const [products, setProducts]         = useState<ClientProduct[]>([]);
  const [persons, setPersons]           = useState<ClientFinancePerson[]>([]);
  const [categories, setCategories]     = useState<ClientCategory[]>([]);
  const [loading, setLoading]           = useState(true);
  const [refreshing, setRefreshing]     = useState(false);
  const hasFetched = useRef(false);
  const [txTotal, setTxTotal]             = useState(0);
  const [txLoadingMore, setTxLoadingMore] = useState(false);

  const applyData = useCallback((data: Omit<FinanceCache, "ts">) => {
    if (data.summary)                 setSummary(data.summary);
    if (Array.isArray(data.wallets))  setWallets(data.wallets);
    if (Array.isArray(data.transactions)) setTransactions(data.transactions);
    if (Array.isArray(data.products)) setProducts(data.products);
    if (Array.isArray(data.persons))  setPersons(data.persons);
    if (Array.isArray(data.categories)) setCategories(data.categories);
  }, []);

  const fetchAll = useCallback(async (background = false) => {
    if (background) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [sumRes, walRes, txRes, prodRes, perRes, catRes] = await Promise.all([
        fetch("/api/finance/summary").then((r) => (r.ok ? r.json() : null)),
        fetch("/api/finance/wallets").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/finance/transactions?limit=50").then((r) => (r.ok ? r.json() : { transactions: [] })),
        fetch("/api/finance/products").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/finance/persons").then((r) => (r.ok ? r.json() : [])),
        fetch("/api/finance/categories").then((r) => (r.ok ? r.json() : [])),
      ]);

      const fresh: Omit<FinanceCache, "ts"> = {
        summary:      sumRes ?? null,
        wallets:      Array.isArray(walRes) ? walRes : [],
        transactions: txRes?.transactions ?? [],
        products:     Array.isArray(prodRes) ? prodRes : [],
        persons:      Array.isArray(perRes)  ? perRes  : [],
        categories:   Array.isArray(catRes)  ? catRes  : [],
      };

      applyData(fresh);
      writeCache(fresh);
      setTxTotal(txRes?.pagination?.total ?? fresh.transactions.length);
    } catch (err) {
      console.error("[useFinanceData] fetch error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyData]);

  // ── Initial load ────────────────────────────────────────────
  useEffect(() => {
    if (!enabled || hasFetched.current) return;
    hasFetched.current = true;

    const cached = readCache();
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
  }, [enabled, applyData, fetchAll]);

  // ── loadMoreTransactions: append next page ─────────────────
  const loadMoreTransactions = useCallback(async () => {
    if (txLoadingMore) return;
    setTxLoadingMore(true);
    try {
      const res = await fetch(`/api/finance/transactions?limit=20&skip=${transactions.length}`);
      if (!res.ok) return;
      const json = await res.json();
      const newTxs: ClientTransaction[] = json.transactions ?? [];
      setTransactions((prev) => [...prev, ...newTxs]);
      setTxTotal(json.pagination?.total ?? txTotal);
    } catch { /* silent */ }
    finally { setTxLoadingMore(false); }
  }, [txLoadingMore, transactions.length, txTotal]);

  // ── invalidate: clear cache + re-fetch ─────────────────────
  const invalidate = useCallback(async () => {
    clearFinanceCache();
    setTxTotal(0);
    hasFetched.current = false;
    await fetchAll(false);
    hasFetched.current = true;
  }, [fetchAll]);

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
