"use client";

// app/features/finance/components/BackupButton.tsx
// Downloads a JSON backup of all finance data to the user's device.

import { useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function BackupButton({
  variant = "icon",
  onNavigate,
}: {
  variant?: "icon" | "menu";
  onNavigate?: () => void;
} = {}) {
  const [busy, setBusy] = useState(false);

  const handleBackup = async () => {
    if (busy) return;
    onNavigate?.();
    setBusy(true);
    try {
      const res = await fetch("/api/finance/backup");
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        alert(`❌ فشل إنشاء النسخة الاحتياطية: ${data?.error || res.status}`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `lifecore-backup-${todayLocal()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      alert("❌ حدث خطأ أثناء إنشاء النسخة الاحتياطية.");
    } finally {
      setBusy(false);
    }
  };

  if (variant === "menu") {
    return (
      <button
        type="button"
        onClick={handleBackup}
        disabled={busy}
        className="w-full min-h-[44px] flex items-center gap-2 px-3 text-right text-xs font-bold text-text active:bg-bg disabled:opacity-50"
      >
        <span>{busy ? "…" : "💾"}</span>
        <span>نسخة احتياطية</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleBackup}
      disabled={busy}
      title="تنزيل نسخة احتياطية من البيانات المالية"
      className="w-8 h-8 flex items-center justify-center rounded-xl bg-surface border border-border text-text-muted hover:text-primary hover:border-primary/40 active:scale-95 transition-all text-base disabled:opacity-50"
    >
      {busy ? <span className="text-[10px] animate-pulse">…</span> : "💾"}
    </button>
  );
}