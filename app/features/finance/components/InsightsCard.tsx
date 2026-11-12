"use client";

// app/features/finance/components/InsightsCard.tsx
// Small read-only card of server-built observations, filtered by the active
// scope. Nothing is rendered while the numbers are locked, and the card hides
// itself entirely when there is nothing to show for that scope.

import type { ClientInsight } from "@/features/finance/client-types";
import type { ScopeFilter } from "@/features/finance/hooks/useFinanceData";
import { MAX_SHOWN } from "@/features/finance/services/insights";

export default function InsightsCard({
  insights,
  scope,
  isSensitiveRevealed,
  onOpenMetric,
}: {
  insights: ClientInsight[];
  scope: ScopeFilter;
  isSensitiveRevealed: boolean;
  onOpenMetric: (metric: string) => void;
}) {
  if (!isSensitiveRevealed) return null;

  const filtered = scope === "all" ? insights : insights.filter((i) => i.scope === scope);
  const shown = filtered.slice(0, MAX_SHOWN);
  if (shown.length === 0) return null;

  return (
    <div className="bg-surface border border-border rounded-2xl overflow-hidden text-right">
      <ul>
        {shown.map((i) => (
          <li key={i.id} className="border-b border-border last:border-b-0">
            <button
              type="button"
              disabled={!i.metric}
              onClick={() => i.metric && onOpenMetric(i.metric)}
              className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2.5 text-right text-xs font-bold text-text disabled:cursor-default active:bg-bg/60"
            >
              <span className="shrink-0">{i.tone === "warn" ? "⚠️" : "ℹ️"}</span>
              <span className="flex-1 leading-snug">{i.text}</span>
              {i.metric && <span className="shrink-0 text-text-muted opacity-50">›</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
