"use client";

// app/components/SearchSheet.tsx
// App-wide search: finance data from the server (transactions incl. notes,
// persons, products, categories, wallets, suppliers) plus local modules
// (missions, notes, links, people) searched on-device. Matching is
// Arabic-insensitive and typo-tolerant (features/search/arabic.ts), so
// «زبداى» finds the expense noted as «زبادي».

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Portal from "@/features/finance/components/Portal";
import { formatMoney } from "@/features/finance/utils";
import { searchScore } from "@/features/search/arabic";
import type { ClientTransaction } from "@/features/finance/client-types";

interface FinanceResults {
  transactions: Array<
    ClientTransaction & {
      personName: string | null;
      productName: string | null;
      categoryName: string | null;
      walletName: string | null;
    }
  >;
  persons: Array<{ _id: string; name: string; phone?: string }>;
  products: Array<{ _id: string; name: string }>;
  categories: Array<{ _id: string; name: string }>;
  wallets: Array<{ _id: string; name: string }>;
  suppliers: Array<{
    _id: string;
    name: string;
    matchedProducts: Array<{ name: string; price: number }>;
  }>;
}

interface LocalResults {
  missions: Array<{ id: string; title: string; completedAt?: number }>;
  notes: Array<{ id: string; title: string; content: string }>;
  links: Array<{ id: string; title: string; url: string }>;
  people: Array<{ id: string; name: string; phone?: string }>;
}

const EMPTY_FINANCE: FinanceResults = {
  transactions: [],
  persons: [],
  products: [],
  categories: [],
  wallets: [],
  suppliers: [],
};
const EMPTY_LOCAL: LocalResults = { missions: [], notes: [], links: [], people: [] };

const TX_TYPE_LABEL: Record<string, string> = {
  expense: "مصروف",
  income: "دخل",
  purchase: "شراء",
  sale: "بيع",
  credit_sale: "بيع آجل",
  lending: "سلفة",
  borrowing: "استلاف",
  collection: "تحصيل",
  repayment: "سداد",
  commission: "عمولة",
  product_cost: "تكلفة إضافية",
  transfer: "تحويل",
  deposit: "إيداع",
  withdrawal: "سحب",
  sale_return: "مرتجع بيع",
  purchase_return: "مرتجع شراء",
  write_off: "شطب",
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Finance page passes these to open the edit modal / person drawer in place. */
  onOpenTransaction?: (tx: ClientTransaction) => void;
  onOpenPerson?: (personId: string) => void;
}

export default function SearchSheet({ isOpen, onClose, onOpenTransaction, onOpenPerson }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [finance, setFinance] = useState<FinanceResults>(EMPTY_FINANCE);
  const [local, setLocal] = useState<LocalResults>(EMPTY_LOCAL);
  const [completedQuery, setCompletedQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const requestSeq = useRef(0);

  // Reset on each open (render-phase adjustment, no effect setState).
  const [wasOpen, setWasOpen] = useState(false);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setQuery("");
      setFinance(EMPTY_FINANCE);
      setLocal(EMPTY_LOCAL);
    }
  }

  useEffect(() => {
    if (isOpen) {
      // Let the sheet mount before focusing (mobile keyboard).
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  useEffect(() => {
    const q = query.trim();
    if (!isOpen || q.length < 2) return;
    const seq = ++requestSeq.current;
    const timer = setTimeout(() => {
      void (async () => {
        // Finance (server) + local modules (device) in parallel.
        const financePromise = fetch(`/api/finance/search?q=${encodeURIComponent(q)}`)
          .then((r) => (r.ok ? r.json() : EMPTY_FINANCE))
          .catch(() => EMPTY_FINANCE);
        const localPromise = (async (): Promise<LocalResults> => {
          try {
            const [{ getAllMissions }, { getAllNotes }, { getAllLinks }, { getAllPeople }] =
              await Promise.all([
                import("@/features/missions/db/missions.repo"),
                import("@/features/notes/db/notes.repo"),
                import("@/features/links/db/links.repo"),
                import("@/features/people/db/people.repo"),
              ]);
            const [missions, notes, links, people] = await Promise.all([
              getAllMissions(),
              getAllNotes(),
              getAllLinks(),
              getAllPeople(),
            ]);
            const pick = <T,>(list: T[], haystackOf: (item: T) => string) =>
              list
                .map((item) => ({ item, score: searchScore(haystackOf(item), q) }))
                .filter((r) => r.score > 0)
                .sort((a, b) => b.score - a.score)
                .slice(0, 10)
                .map((r) => r.item);
            return {
              missions: pick(missions, (m) => `${m.title} ${m.description ?? ""} ${m.tags.join(" ")}`),
              notes: pick(
                notes.filter((n) => !n.deletedAt),
                (n) => `${n.title} ${n.content}`
              ),
              links: pick(links, (l) => `${l.title} ${l.description ?? ""} ${l.url} ${l.tags.join(" ")}`),
              people: pick(people, (p) => `${p.name} ${p.phone ?? ""} ${p.notes ?? ""} ${p.tags.join(" ")}`),
            };
          } catch {
            return EMPTY_LOCAL;
          }
        })();

        const [fin, loc] = await Promise.all([financePromise, localPromise]);
        if (requestSeq.current !== seq) return; // a newer query won
        setFinance(fin);
        setLocal(loc);
        setCompletedQuery(q);
      })();
    }, 250);
    return () => clearTimeout(timer);
  }, [query, isOpen]);

  if (!isOpen) return null;

  const go = (path: string) => {
    onClose();
    router.push(path);
  };

  const searching = query.trim().length >= 2 && completedQuery !== query.trim();
  const total =
    finance.transactions.length +
    finance.persons.length +
    finance.products.length +
    finance.categories.length +
    finance.wallets.length +
    finance.suppliers.length +
    local.missions.length +
    local.notes.length +
    local.links.length +
    local.people.length;

  const section = (title: string, children: React.ReactNode) => (
    <div className="space-y-1">
      <p className="px-1 pt-3 pb-1 text-[11px] font-black text-text-muted">{title}</p>
      {children}
    </div>
  );

  const row = (
    key: string,
    icon: string,
    title: string,
    sub: string | null,
    side: string | null,
    onClick: () => void
  ) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 bg-surface border border-border rounded-2xl px-3 py-2.5 text-right active:scale-[0.99] transition-transform"
    >
      <span className="text-base shrink-0">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-bold truncate">{title}</span>
        {sub && <span className="block text-[11px] text-text-muted truncate">{sub}</span>}
      </span>
      {side && <span className="text-sm font-black shrink-0">{side}</span>}
    </button>
  );

  return (
    <Portal>
      <div className="fixed inset-0 z-[100] bg-bg flex flex-col">
        <div
          className="flex items-center gap-2 px-3 pb-2"
          style={{ paddingTop: "calc(0.75rem + env(safe-area-inset-top))" }}
        >
          <div className="flex-1 flex items-center gap-2 bg-surface border border-border rounded-2xl px-3 min-h-[48px]">
            <span className="text-base">🔍</span>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث في كل حاجة… ملاحظة، شخص، منتج، مهمة"
              className="flex-1 bg-transparent outline-none text-sm font-bold placeholder:text-text-muted placeholder:font-normal"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="مسح البحث"
                className="text-text-muted text-sm px-1"
              >
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-3 rounded-2xl bg-surface border border-border text-sm font-bold active:scale-95 transition-transform"
          >
            إلغاء
          </button>
        </div>

        <div
          className="flex-1 overflow-y-auto px-3 pb-6 max-w-2xl w-full mx-auto"
          style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}
        >
          {query.trim().length < 2 ? (
            <p className="text-center text-sm text-text-muted pt-10 leading-relaxed">
              اكتب كلمتين على الأقل.
              <br />
              البحث مش حساس لاختلاف الحروف (ة/ه، ي/ى، همزات) وبيتحمل غلطة إملائية صغيرة.
            </p>
          ) : searching && total === 0 ? (
            <p className="text-center text-sm text-text-muted pt-10">جاري البحث…</p>
          ) : total === 0 ? (
            <p className="text-center text-sm text-text-muted pt-10">
              مفيش نتائج لـ«{query.trim()}»
            </p>
          ) : (
            <>
              {finance.transactions.length > 0 &&
                section(
                  "💰 حركات مالية",
                  finance.transactions.map((tx) =>
                    row(
                      tx._id,
                      "🧾",
                      tx.notes?.trim() ||
                        tx.categoryName ||
                        tx.productName ||
                        tx.personName ||
                        TX_TYPE_LABEL[tx.type] ||
                        tx.type,
                      [
                        TX_TYPE_LABEL[tx.type] ?? tx.type,
                        tx.categoryName,
                        tx.personName,
                        tx.productName,
                        new Date(tx.date).toLocaleDateString("ar-EG", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        }),
                      ]
                        .filter(Boolean)
                        .join(" · "),
                      formatMoney(tx.amount),
                      () => {
                        if (onOpenTransaction) {
                          onClose();
                          onOpenTransaction(tx);
                        } else {
                          go("/finance");
                        }
                      }
                    )
                  )
                )}

              {finance.persons.length > 0 &&
                section(
                  "👥 أشخاص (مالية)",
                  finance.persons.map((p) =>
                    row(p._id, "👤", p.name, p.phone ?? null, null, () => {
                      if (onOpenPerson) {
                        onClose();
                        onOpenPerson(p._id);
                      } else {
                        go("/finance");
                      }
                    })
                  )
                )}

              {finance.products.length > 0 &&
                section(
                  "📦 منتجات",
                  finance.products.map((p) => row(p._id, "📦", p.name, null, null, () => go("/finance")))
                )}

              {finance.suppliers.length > 0 &&
                section(
                  "🚚 موردون",
                  finance.suppliers.map((s) =>
                    row(
                      s._id,
                      "🚚",
                      s.name,
                      s.matchedProducts.length > 0
                        ? s.matchedProducts.map((mp) => `${mp.name} — ${formatMoney(mp.price)}`).join(" · ")
                        : null,
                      null,
                      () => go("/suppliers")
                    )
                  )
                )}

              {(finance.categories.length > 0 || finance.wallets.length > 0) &&
                section(
                  "🏷️ تصنيفات ومحافظ",
                  [
                    ...finance.categories.map((c) =>
                      row(`cat-${c._id}`, "🏷️", c.name, "تصنيف", null, () => go("/finance"))
                    ),
                    ...finance.wallets.map((w) =>
                      row(`wal-${w._id}`, "💳", w.name, "محفظة", null, () => go("/finance"))
                    ),
                  ]
                )}

              {local.missions.length > 0 &&
                section(
                  "🎯 مهام",
                  local.missions.map((m) =>
                    row(m.id, "🎯", m.title, m.completedAt ? "منجزة" : "قيد التنفيذ", null, () =>
                      go("/missions")
                    )
                  )
                )}

              {local.notes.length > 0 &&
                section(
                  "📝 ملاحظات",
                  local.notes.map((n) =>
                    row(n.id, "📝", n.title || "بدون عنوان", n.content.slice(0, 80), null, () =>
                      go("/notes")
                    )
                  )
                )}

              {local.people.length > 0 &&
                section(
                  "🧑 أشخاص",
                  local.people.map((p) =>
                    row(p.id, "🧑", p.name, p.phone ?? null, null, () => go(`/people/${p.id}`))
                  )
                )}

              {local.links.length > 0 &&
                section(
                  "🔗 روابط",
                  local.links.map((l) =>
                    row(l.id, "🔗", l.title, l.url, null, () => {
                      onClose();
                      window.open(l.url, "_blank", "noopener,noreferrer");
                    })
                  )
                )}
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}
