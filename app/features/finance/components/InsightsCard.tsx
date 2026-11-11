"use client";

// app/features/finance/components/InsightsCard.tsx
// Small read-only card of server-built observations, filtered by the active
// scope. Hidden entirely when there is nothing to show for that scope.

import type { ClientInsight } from "@/features/finance/client-types";
import type { ScopeFilter } from "@/features/finance/hooks/useFinanceData";

export default function InsightsCard({
  insights,
  scope,
  isSensitiveRevealed,
  onUnlock,
  onOpenMetric,
}: {
  insights: ClientInsight[];
  scope: ScopeFilter;
  isSensitiveRevealed: boolean;
  onUnlock: () => void;
  onOpenMetric: (metric: string) => void;
}) {
  const shown = scope === "all" ? insights : insights.filter((i) => i.scope === scope);
  if (shown.length === 0) return null;

  return (
    <div className="bg-surface border border-border rounded-2xl overflow-hidden text-right">
      {!isSensitiveRevealed ? (
        <button
          type="button"
          onClick={onUnlock}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold text-text-muted active:bg-bg/60"
        >
          <span>🔒</span>
          <span>افتح الأرقام لعرض الملاحظات</span>
        </button>
      ) : (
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
      )}
    </div>
  );
}
