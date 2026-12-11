"use client";

// app/features/finance/hooks/useDues.ts
//
// Installment dues with the same persistent, version-gated cache as the rest
// of finance (see useFinanceData): render the cached list instantly, ask the
// tiny version endpoint whether anything changed, and only then refetch
// /api/finance/dues. A new Cairo day also refetches (days-until-due moves).

import { useEffect, useState } from "react";
import type { DueItem } from "@/features/finance/services/dues";
import {
  DUES_KEY,
  cairoToday,
  fetchFinanceVersion,
  readVersionStamp,
} from "./useFinanceData";

interface DuesCache {
  version: string;
  date: string;
  dues: DueItem[];
}

function readDuesCache(): DuesCache | null {
  try {
    const raw = localStorage.getItem(DUES_KEY);
    return raw ? (JSON.parse(raw) as DuesCache) : null;
  } catch {
    return null;
  }
}

/**
 * @param enabled  fetch only when true (finance page: after auth)
 * @param refreshKey  change this to re-run the version check (e.g. after a
 *                    mutation reloads the persons list)
 */
export function useDues(enabled: boolean, refreshKey?: unknown): DueItem[] {
  const [dues, setDues] = useState<DueItem[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    void (async () => {
      const cached = readDuesCache();
      if (cached && !cancelled) setDues(cached.dues);

      const stamp = readVersionStamp();
      const version = await fetchFinanceVersion();
      if (cancelled) return;
      if (
        cached &&
        version &&
        cached.version === version &&
        cached.date === cairoToday() &&
        stamp?.version === version
      ) {
        return; // unchanged — cached dues are current, zero downloads
      }

      try {
        const res = await fetch("/api/finance/dues");
        if (!res.ok) return;
        const data = await res.json();
        const fresh: DueItem[] = Array.isArray(data?.dues) ? data.dues : [];
        if (!cancelled) setDues(fresh);
        if (version) {
          try {
            localStorage.setItem(
              DUES_KEY,
              JSON.stringify({ version, date: cairoToday(), dues: fresh })
            );
          } catch {
            // ignore
          }
        }
      } catch {
        // silent — cached list (if any) stays on screen
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey]);

  return dues;
}
