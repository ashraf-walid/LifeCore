"use client";

// app/features/finance/hooks/useFinanceData.ts
//
// Client-side persistent cache for finance data.
//
// Strategy:
//   - Buckets live in localStorage, so they survive closing the app — the
//     finance page renders instantly from cache on every open, with no
//     skeleton and no network wait.
//   - Freshness is version-gated, not time-gated: on open the client asks
//     GET /api/finance/version (~100 bytes) whether anything changed since
//     the cached stamp. Unchanged → zero data downloads. Changed (or a new
//     Cairo day, since insights/dues are date-sensitive) → one background
//     refetch while the cached figures stay on screen.
//   - "Static" data (wallets / products / persons / categories) lives in ONE
//     shared bucket (finance_core_v3). The month-scoped summary keeps one
//     bucket per month (finance_summary_v3_{month}); transactions keep one
//     per scope (finance_tx_v3_{scope}). Switching month/scope re-reads the
//     matching bucket — no list ever flashes a skeleton.
//   - After any mutation the caller invokes `invalidate()`, which silently
//     re-fetches and re-stamps the version, WITHOUT flipping `loading`.
//   - Logout purges every bucket (clearFinanceCache). The figures themselves
//     stay behind the sensitive-numbers lock in the UI.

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
const CORE_KEY = "finance_core_v3";
// The month-scoped summary keeps one bucket per browsed month, so changing the
// month re-reads only the summary — wallets/products/persons/categories stay
// cached and every list stays on screen.
const SUMMARY_KEY_PREFIX = "finance_summary_v3_";
const TX_KEY_PREFIX = "finance_tx_v3_";
/** Stamp of the dataset the buckets were fetched from (+ Cairo fetch date). */
const VERSION_KEY = "finance_version_v3";
/** Dues cache (see hooks/useDues.ts) — purged together with the buckets. */
export const DUES_KEY = "finance_dues_v3";
/** Per-person statement cache (PersonDrawer) — purged with the buckets. */
export const PERSON_KEY_PREFIX = "finance_person_v3_";
/** Per-product statement cache (ProductDrawer) — purged with the buckets. */
export const PRODUCT_KEY_PREFIX = "finance_product_v3_";
/** Derived-view caches (breakdown / category / expense-total) — purged too. */
export const VIEW_KEY_PREFIX = "finance_view_v3_";
const LEGACY_SESSION_PREFIXES = ["finance_core_v2", "finance_summary_v2_", "finance_tx_v2_", "finance_data_v1"];

/** Today's calendar date in Cairo as YYYY-MM-DD (insights/dues are date-sensitive). */
export function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

interface VersionStamp {
  version: string;
  date: string;
}

export function readVersionStamp(): VersionStamp | null {
  try {
    const raw = localStorage.getItem(VERSION_KEY);
    return raw ? (JSON.parse(raw) as VersionStamp) : null;
  } catch {
    return null;
  }
}

function writeVersionStamp(version: string) {
  try {
    localStorage.setItem(VERSION_KEY, JSON.stringify({ version, date: cairoToday() }));
  } catch {
    // ignore
  }
}

/** Fetches the server's current finance version stamp (null when unreachable). */
export async function fetchFinanceVersion(): Promise<string | null> {
  try {
    const res = await fetch("/api/finance/version");
    if (!res.ok) return null;
    const json = await res.json();
    return typeof json?.version === "string" ? json.version : null;
  } catch {
    return null;
  }
}

// ── Derived-view cache (breakdown sheet, category expenses, expense total) ─
// Same contract as the buckets: render the cached view instantly, ask the
// tiny version endpoint whether the dataset moved, and only then refetch.
// A new Cairo day also refetches (relative-date figures move with the day).
export interface CachedView<T> {
  version: string | null;
  date: string;
  data: T;
}

export function readCachedView<T>(key: string): CachedView<T> | null {
  try {
    const raw = localStorage.getItem(`${VIEW_KEY_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as CachedView<T>) : null;
  } catch {
    return null;
  }
}

export function writeCachedView<T>(key: string, data: T, version: string | null) {
  try {
    localStorage.setItem(
      `${VIEW_KEY_PREFIX}${key}`,
      JSON.stringify({ version, date: cairoToday(), data } satisfies CachedView<T>)
    );
  } catch {
    // ignore
  }
}

/** True when the cached view is current: same dataset version, same day. */
export function isCachedViewFresh<T>(
  cached: CachedView<T> | null,
  version: string | null
): boolean {
  return !!cached && !!version && cached.version === version && cached.date === cairoToday();
}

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
  // "current" is pinned to the Cairo year-month so a month rollover never
  // serves last month's summary as this month's.
  return `${SUMMARY_KEY_PREFIX}${month ?? `current-${cairoToday().slice(0, 7)}`}`;
}

// ── Helpers ────────────────────────────────────────────────────────────────
// Buckets never expire by time: the version stamp decides freshness, and a
// stale bucket on screen beats a skeleton while revalidation runs.
function readBucket<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeBucket(key: string, data: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // localStorage full or unavailable — fail silently, data still in state
  }
}

const readCore = () => readBucket<CoreCache>(CORE_KEY);
const writeCore = (data: Omit<CoreCache, "ts">) =>
  writeBucket(CORE_KEY, { ...data, ts: Date.now() });
const readTx = (scope: ScopeFilter) => readBucket<TxCache>(txKeyFor(scope));
const writeTx = (scope: ScopeFilter, data: { transactions: ClientTransaction[]; total: number }) =>
  writeBucket(txKeyFor(scope), { ...data, ts: Date.now() });
const readSummary = (key: string) => readBucket<SummaryCache>(key);
const writeSummary = (key: string, summary: FinanceSummaryData) =>
  writeBucket(key, { ts: Date.now(), summary });

/** Removes buckets written by previous cache layouts (session-scoped v1/v2). */
function cleanupLegacy() {
  try {
    const stale: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && LEGACY_SESSION_PREFIXES.some((p) => key.startsWith(p))) stale.push(key);
    }
    for (const key of stale) sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function clearFinanceCache() {
  try {
    // Purge every bucket: core, summary per month, tx per scope, dues, stamp.
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith(CORE_KEY) ||
          key.startsWith(SUMMARY_KEY_PREFIX) ||
          key.startsWith(TX_KEY_PREFIX) ||
          key.startsWith(PERSON_KEY_PREFIX) ||
          key.startsWith(PRODUCT_KEY_PREFIX) ||
          key.startsWith(VIEW_KEY_PREFIX) ||
          key === VERSION_KEY ||
          key === DUES_KEY)
      ) {
        stale.push(key);
      }
    }
    for (const key of stale) localStorage.removeItem(key);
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
        // Serve from cache instantly — no loading state shown. Freshness is
        // the revalidation effect's job (version stamp), not a timer.
        applyStatic(cached);
        setLoading(false);
      } else {
        fetchStatic(false);
      }
    })();
  }, [enabled, applyStatic, fetchStatic]);

  // ── Version-gated revalidation ──────────────────────────────
  // Once per mount: ask the server (~100 bytes) whether the dataset changed
  // since the cached stamp. Unchanged + same Cairo day → no data downloads
  // at all. Changed / new day / no stamp → one background refetch of the
  // visible buckets while cached figures stay on screen.
  const revalidated = useRef(false);
  useEffect(() => {
    if (!enabled || revalidated.current) return;
    revalidated.current = true;

    void (async () => {
      const stamp = readVersionStamp();
      const version = await fetchFinanceVersion();
      if (!version) return; // offline/unreachable — keep serving cache
      if (stamp && stamp.version === version && stamp.date === cairoToday()) {
        return; // nothing changed — zero downloads
      }
      if (!readCore()) {
        // First-ever load: bucket effects are already foreground-fetching;
        // stamp only once a core bucket exists so a failed first fetch
        // cannot mark an empty cache as fresh.
        return;
      }
      await Promise.all([
        fetchStatic(true),
        fetchSummary(latestMonthRef.current, true),
        fetchTx(latestScopeRef.current, true),
      ]);
      writeVersionStamp(version);
    })();
  }, [enabled, fetchStatic, fetchSummary, fetchTx]);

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
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith(SUMMARY_KEY_PREFIX) && key !== keepSummary) {
          localStorage.removeItem(key);
        }
      }
      for (const s of SCOPE_VALUES) {
        if (s !== scope) localStorage.removeItem(txKeyFor(s));
      }
    } catch {
      // storage unavailable — nothing to purge
    }
    await Promise.all([fetchStatic(true), fetchSummary(month, true), fetchTx(scope, true)]);
    // Re-stamp so the next open knows the cache already includes this
    // mutation; if the stamp cannot be fetched, drop it so the next open
    // revalidates instead of trusting a possibly-stale cache.
    const version = await fetchFinanceVersion();
    if (version) {
      writeVersionStamp(version);
    } else {
      try {
        localStorage.removeItem(VERSION_KEY);
      } catch {
        // ignore
      }
    }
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
