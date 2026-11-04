// app/features/suppliers/hooks/useSuppliersData.ts
"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { ClientSupplier } from "../client-types";

const CACHE_KEY = "suppliers_data_v2"; // v2: أُضيفت المنتجات للاستجابة
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface SuppliersCache {
  ts: number;
  suppliers: ClientSupplier[];
}

function readCache(): SuppliersCache | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: SuppliersCache = JSON.parse(raw);
    if (Date.now() - parsed.ts > CACHE_TTL_MS) {
      sessionStorage.removeItem(CACHE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(suppliers: ClientSupplier[]) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ suppliers, ts: Date.now() }));
  } catch { /* silent */ }
}

export function clearSuppliersCache() {
  try { sessionStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
}

export interface UseSuppliersDataReturn {
  suppliers: ClientSupplier[];
  loading: boolean;
  refreshing: boolean;
  invalidate: () => Promise<void>;
}

export function useSuppliersData(enabled: boolean): UseSuppliersDataReturn {
  const [suppliers, setSuppliers] = useState<ClientSupplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasFetched = useRef(false);

  const fetchAll = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/suppliers");
      if (res.ok) {
        const data: ClientSupplier[] = await res.json();
        setSuppliers(data);
        writeCache(data);
      }
    } catch (err) {
      console.error("[useSuppliersData] fetch error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || hasFetched.current) return;
    hasFetched.current = true;
    const cached = readCache();
    if (cached) {
      setSuppliers(cached.suppliers);
      setLoading(false);
      if (Date.now() - cached.ts > 60_000) fetchAll(true);
    } else {
      fetchAll(false);
    }
  }, [enabled, fetchAll]);

  const invalidate = useCallback(async () => {
    clearSuppliersCache();
    hasFetched.current = false;
    await fetchAll(false);
    hasFetched.current = true;
  }, [fetchAll]);

  return { suppliers, loading, refreshing, invalidate };
}

