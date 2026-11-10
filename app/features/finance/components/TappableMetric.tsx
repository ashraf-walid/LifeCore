"use client";
import type { ReactNode, KeyboardEvent } from "react";

interface Props {
  metric: string;
  onOpen: (metric: string) => void;
  children: ReactNode;
  className?: string;
}

/** Wraps an existing card so tapping it opens its breakdown sheet. */
export default function TappableMetric({ metric, onOpen, children, className = "" }: Props) {
  const handleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(metric);
    }
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="عرض تفاصيل الرقم"
      onClick={() => onOpen(metric)}
      onKeyDown={handleKey}
      className={`relative h-full min-h-[44px] cursor-pointer select-none transition-transform active:scale-[0.98] ${className}`}
    >
      {children}
      <span
        aria-hidden
        className="pointer-events-none absolute left-2 top-2 text-sm opacity-40"
      >
        ‹
      </span>
    </div>
  );
}
