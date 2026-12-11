// app/features/suppliers/hooks/useSuppliersData.ts
"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { ClientSupplier } from "../client-types";

// Persistent (localStorage), version-gated cache — same contract as finance:
// render instantly on every open, ask /api/suppliers/version (~100 bytes)
// whether anything changed, and only then download the list. The old
// sessionStorage cache died on every app close, so each open refetched all
// suppliers and products.
const CACHE_KEY = "suppliers_data_v3";

interface SuppliersCache {
  version: string | null;
  suppliers: ClientSupplier[];
}

function readCache(): SuppliersCache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as SuppliersCache) : null;
  } catch {
    return null;
  }
}

function writeCache(suppliers: ClientSupplier[], version: string | null) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ suppliers, version }));
  } catch { /* silent */ }
}

export function clearSuppliersCache() {
  try { localStorage.removeItem(CACHE_KEY); } catch { /* ignore */ }
  try { sessionStorage.removeItem("suppliers_data_v2"); } catch { /* ignore */ }
}

async function fetchSuppliersVersion(): Promise<string | null> {
  try {
    const res = await fetch("/api/suppliers/version");
    if (!res.ok) return null;
    const json = await res.json();
    return typeof json?.version === "string" ? json.version : null;
  } catch {
    return null;
  }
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

  const fetchAll = useCallback(async (background = false, knownVersion?: string | null) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/suppliers");
      if (res.ok) {
        const data: ClientSupplier[] = await res.json();
        setSuppliers(data);
        writeCache(data, knownVersion ?? (await fetchSuppliersVersion()));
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
      void (async () => {
        const version = await fetchSuppliersVersion();
        if (!version || cached.version === version) return; // unchanged/offline
        fetchAll(true, version);
      })();
    } else {
      fetchAll(false);
    }
  }, [enabled, fetchAll]);

  const invalidate = useCallback(async () => {
    clearSuppliersCache();
    await fetchAll(true);   // بلا وميض، ويظهر "يتحدث..." فقط
  }, [fetchAll]);

  return { suppliers, loading, refreshing, invalidate };
}

