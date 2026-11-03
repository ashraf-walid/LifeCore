// app/suppliers/page.tsx
"use client";

import { useState, useMemo } from "react";
import AppShell from "@/components/layout/AppShell";
import LoginModal from "@/features/finance/components/LoginModal";
import { useSuppliersData } from "@/features/suppliers/hooks/useSuppliersData";
import SupplierFormModal from "@/features/suppliers/components/SupplierFormModal";
import SupplierDrawer from "@/features/suppliers/components/SupplierDrawer";
import type { ClientSupplier } from "@/features/suppliers/client-types";
import { useEffect } from "react";

type AuthStatus = "checking" | "authenticated" | "unauthenticated";

export default function SuppliersPage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [search, setSearch] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<ClientSupplier | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null);

  // ── Auth check ─────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/suppliers");
        setAuthStatus(res.status === 401 || res.status === 403 ? "unauthenticated" : "authenticated");
      } catch {
        setAuthStatus("unauthenticated");
      }
    })();
  }, []);

  const { suppliers, loading, refreshing, invalidate } = useSuppliersData(authStatus === "authenticated");

  const filtered = useMemo(() => {
    if (!search.trim()) return suppliers;
    const q = search.toLowerCase();
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.phones.some((p) => p.includes(q)) ||
        (s.address ?? "").toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s._id === selectedSupplierId) ?? null,
    [suppliers, selectedSupplierId]
  );

  const handleExportAll = async (format: "json" | "csv") => {
    if (format === "csv") {
      window.open("/api/suppliers/export?format=csv", "_blank");
    } else {
      const res = await fetch("/api/suppliers/export?format=json");
      if (!res.ok) { alert("فشل التصدير."); return; }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `suppliers-export-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  // ── Auth gates ─────────────────────────────────────────────
  if (authStatus === "checking") {
    return (
      <AppShell>
        <div className="flex items-center justify-center min-h-[60vh]">
          <p className="text-sm text-text-muted animate-pulse">جاري التحقق...</p>
        </div>
      </AppShell>
    );
  }

  if (authStatus === "unauthenticated") {
    return (
      <AppShell>
        <LoginModal onSuccess={() => setAuthStatus("authenticated")} />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto px-4 py-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-text flex items-center gap-2">
              🏪 <span>الموردون</span>
            </h1>
            {!loading && (
              <p className="text-xs text-text-muted mt-0.5">
                {suppliers.length} مورد · {suppliers.reduce((acc, s) => acc + s.productsCount, 0)} منتج
                {refreshing && <span className="mr-2 text-primary animate-pulse">يتحدث...</span>}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {/* Export dropdown */}
            <div className="relative group">
              <button className="p-2 rounded-xl bg-bg border border-border text-text-muted hover:text-primary hover:border-primary transition-colors text-sm" title="تصدير">
                📥
              </button>
              <div className="absolute left-0 top-full mt-1 bg-surface border border-border rounded-xl shadow-lg overflow-hidden z-10 hidden group-hover:block min-w-[120px]">
                <button onClick={() => handleExportAll("csv")} className="w-full text-right px-3 py-2 text-xs hover:bg-bg transition-colors">
                  📄 تصدير CSV
                </button>
                <button onClick={() => handleExportAll("json")} className="w-full text-right px-3 py-2 text-xs hover:bg-bg transition-colors">
                  📦 تصدير JSON
                </button>
              </div>
            </div>
            {/* Add supplier */}
            <button
              onClick={() => { setEditingSupplier(null); setIsFormOpen(true); }}
              className="flex items-center gap-1.5 px-3 py-2 bg-primary text-white text-xs font-bold rounded-xl active:scale-95 transition-transform"
            >
              <span className="text-base leading-none">+</span>
              <span>إضافة</span>
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، الكود، الهاتف..."
            className="w-full bg-bg border border-border rounded-2xl px-4 py-3 text-sm text-text placeholder:text-text-muted focus:outline-none focus:border-primary transition-colors pr-10"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted text-base">🔍</span>
          {search && (
            <button onClick={() => setSearch("")} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-xs hover:text-text">✕</button>
          )}
        </div>

        {/* Loading skeleton */}
        {loading && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 bg-bg border border-border rounded-2xl animate-pulse" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && suppliers.length === 0 && (
          <div className="text-center py-16">
            <p className="text-5xl mb-4">🏪</p>
            <h2 className="text-base font-bold text-text mb-1">لا يوجد موردون بعد</h2>
            <p className="text-sm text-text-muted mb-4">ابدأ بإضافة أول مورد</p>
            <button
              onClick={() => { setEditingSupplier(null); setIsFormOpen(true); }}
              className="px-4 py-2 bg-primary text-white text-sm font-bold rounded-xl active:scale-95 transition-transform"
            >
              إضافة مورد
            </button>
          </div>
        )}

        {/* No results */}
        {!loading && suppliers.length > 0 && filtered.length === 0 && (
          <div className="text-center py-12">
            <p className="text-4xl mb-3">🔍</p>
            <p className="text-sm text-text-muted">لا توجد نتائج لـ &quot;{search}&quot;</p>
          </div>
        )}

        {/* Suppliers list */}
        {!loading && filtered.length > 0 && (
          <div className="space-y-3">
            {filtered.map((supplier) => (
              <button
                key={supplier._id}
                onClick={() => setSelectedSupplierId(supplier._id)}
                className="w-full text-right bg-bg border border-border rounded-2xl p-4 hover:border-primary/50 active:scale-[0.99] transition-all space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-text truncate">{supplier.name}</span>
                      <span className="text-[10px] font-mono text-text-muted bg-border rounded px-1.5 py-0.5 shrink-0">{supplier.code}</span>
                      {!supplier.isActive && (
                        <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 rounded px-1.5 py-0.5 shrink-0">موقوف</span>
                      )}
                    </div>
                    {supplier.phones.length > 0 && (
                      <p className="text-xs text-text-muted mt-1 flex items-center gap-1">
                        <span>📞</span>
                        <span>{supplier.phones.slice(0, 2).join(" · ")}{supplier.phones.length > 2 ? ` +${supplier.phones.length - 2}` : ""}</span>
                      </p>
                    )}
                    {supplier.address && (
                      <p className="text-xs text-text-muted flex items-center gap-1">
                        <span>📍</span><span className="truncate">{supplier.address}</span>
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-lg font-bold text-primary">{supplier.productsCount}</span>
                    <span className="block text-[10px] text-text-muted">منتج</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Supplier Form Modal (add or edit) */}
      <SupplierFormModal
        isOpen={isFormOpen}
        onClose={() => { setIsFormOpen(false); setEditingSupplier(null); }}
        onSuccess={invalidate}
        supplier={editingSupplier}
      />

      {/* Supplier detail drawer */}
      <SupplierDrawer
        supplierId={selectedSupplierId}
        onClose={() => setSelectedSupplierId(null)}
        onMutated={invalidate}
        onEditSupplier={() => {
          if (selectedSupplier) {
            setEditingSupplier(selectedSupplier);
            setIsFormOpen(true);
          }
        }}
      />
    </AppShell>
  );
}

