// app/links/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { useLinksStore } from "@/features/links/store/links.store";
import { markLinksPageOpened } from "@/features/links/db/links.repo";
import AppShell from "@/components/layout/AppShell";
import { Link, LinkCategory } from "@/features/links/types";
import SearchBar from "@/components/ui/SearchBar";

import { useSettingsStore } from "@/features/settings/store/settings.store";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function getFaviconUrl(url: string): string {
  try {
    const { origin } = new URL(url);
    return `https://www.google.com/s2/favicons?domain=${origin}&sz=32`;
  } catch {
    return "";
  }
}

function formatDate(ts: number): string {
  const now = Date.now();
  const diff = now - ts;
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);

  if (minutes < 1) return "الآن";
  if (minutes < 60) return `منذ ${minutes} دقيقة`;
  if (hours < 24) return `منذ ${hours} ساعة`;
  if (days < 7) return `منذ ${days} يوم`;

  return new Date(ts).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getYouTubeAppLink(url: string): string {
  try {
    const urlObj = new URL(url);
    if (
      urlObj.hostname.includes("youtube.com") ||
      urlObj.hostname.includes("youtu.be")
    ) {
      // youtube:// scheme works on iOS and Android to force the app open
      return url.replace(/^https?:\/\//, "youtube://");
    }
  } catch {
    // ignore
  }
  return url;
}

// ─── Empty State ─────────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-text-muted select-none">
      <span className="text-5xl mb-4">🔗</span>
      <p className="text-base font-medium">لا توجد روابط محفوظة</p>
      <p className="text-sm mt-1 opacity-70">احفظ الروابط المهمة في مكان واحد</p>
    </div>
  );
}

// ─── Link Card ────────────────────────────────────────────────────────────────

/** "آخر فتح" wording: how many days since this link was last opened. */
function lastOpenedLabel(link: Link): string {
  const since = link.lastOpenedAt ?? link.createdAt;
  const days = Math.floor((Date.now() - since) / 86400000);
  if (!link.lastOpenedAt) {
    return days <= 0 ? "لم يُفتح بعد" : `لم يُفتح منذ ${days} ${days === 1 ? "يوم" : "أيام"}`;
  }
  if (days <= 0) return "آخر فتح: اليوم";
  if (days === 1) return "آخر فتح: من يوم";
  if (days === 2) return "آخر فتح: من يومين";
  return `آخر فتح: من ${days} أيام`;
}

interface LinkCardProps {
  link: Link;
  onDelete: (id: string) => void;
  onOpen: (id: string) => void;
}

function LinkCard({ link, onDelete, onOpen }: LinkCardProps) {
  const [confirming, setConfirming] = useState(false);
  const [faviconError, setFaviconError] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { settings } = useSettingsStore();

  useEffect(() => {
    setIsMobile(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
    return () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    };
  }, []);

  const handleDeletePress = () => {
    if (confirming) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onDelete(link.id);
    } else {
      setConfirming(true);
      confirmTimer.current = setTimeout(() => setConfirming(false), 3000);
    }
  };

  const cat = settings.linkCategoriesMap[link.category] || settings.linkCategoriesMap.other || { label: "أخرى", icon: "✨" };
  const domain = getDomain(link.url);
  const faviconSrc = getFaviconUrl(link.url);

  // If mobile and YouTube, use the youtube:// scheme
  const finalUrl = isMobile ? getYouTubeAppLink(link.url) : link.url;

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 transition-colors">
      {/* Top row — favicon + title + delete */}
      <div className="flex items-start gap-3">
        {/* Favicon / fallback */}
        <div className="shrink-0 mt-0.5 w-9 h-9 rounded-xl bg-border flex items-center justify-center overflow-hidden">
          {faviconSrc && !faviconError ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={faviconSrc}
              alt=""
              width={20}
              height={20}
              onError={() => setFaviconError(true)}
              className="w-5 h-5 object-contain"
            />
          ) : (
            <span className="text-base">{cat.icon}</span>
          )}
        </div>

        {/* Title + domain */}
        <div className="flex-1 min-w-0">
          <a
            href={finalUrl}
            target={finalUrl.startsWith("youtube://") ? undefined : "_blank"}
            rel="noopener noreferrer"
            onClick={() => onOpen(link.id)}
            className="font-bold text-sm leading-snug line-clamp-2 hover:text-primary transition-colors"
          >
            {link.title}
          </a>
          <p className="text-[11px] text-text-muted mt-0.5 truncate">{domain}</p>
        </div>

        {/* Delete button */}
        <button
          onClick={handleDeletePress}
          aria-label={confirming ? "تأكيد الحذف" : "حذف الرابط"}
          className={`shrink-0 text-xs px-3 py-1 rounded-lg font-medium transition-colors ${
            confirming
              ? "bg-red-500 text-white"
              : "text-text-muted hover:text-red-400 hover:bg-red-400/10"
          }`}
        >
          {confirming ? "تأكيد؟" : "حذف"}
        </button>
      </div>

      {/* Description */}
      {link.description && (
        <p className="mt-3 text-text-muted text-sm leading-relaxed line-clamp-3">
          {link.description}
        </p>
      )}

      {/* Footer — category badge + date + open button */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] bg-border px-2 py-0.5 rounded-full text-text-muted font-medium">
            {cat.icon} {cat.label}
          </span>
          <span className="text-[11px] text-text-muted/50">
            {formatDate(link.createdAt)}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full text-amber-600 dark:text-amber-400 font-bold">
            🕐 {lastOpenedLabel(link)}
          </span>
        </div>

        <a
          href={finalUrl}
          target={finalUrl.startsWith("youtube://") ? undefined : "_blank"}
          rel="noopener noreferrer"
          onClick={() => onOpen(link.id)}
          aria-label="فتح الرابط"
          className="text-primary text-[11px] font-semibold hover:underline flex items-center gap-1"
        >
          فتح
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="11"
            height="11"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </a>
      </div>
    </div>
  );
}

// ─── Add Link Form ────────────────────────────────────────────────────────────

interface AddLinkFormProps {
  onAdd: (
    url: string,
    title: string,
    category: LinkCategory,
    description?: string,
  ) => Promise<void>;
}

function AddLinkForm({ onAdd, onCancel }: AddLinkFormProps & { onCancel: () => void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<LinkCategory>("other");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  const canSave = url.trim().length > 0 && title.trim().length > 0;

  const { settings } = useSettingsStore();

  useEffect(() => {
    // Focus URL input after animation
    const timer = setTimeout(() => urlRef.current?.focus(), 150);
    return () => clearTimeout(timer);
  }, []);

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      await onAdd(
        normalizeUrl(url),
        title.trim(),
        category,
        description.trim() || undefined,
      );
      onCancel();
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") handleSave();
    if (e.key === "Escape") onCancel();
  };

  return (
    <div
      className="bg-surface border border-border rounded-2xl p-4 space-y-4 shadow-xl"
      onKeyDown={handleKeyDown}
    >
      <div className="flex items-center justify-between border-b border-border pb-2 mb-1">
        <h3 className="font-bold text-sm">إضافة رابط جديد</h3>
      </div>

      {/* URL */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-text-muted px-1">
          الرابط
        </label>
        <input
          ref={urlRef}
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com"
          dir="ltr"
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary text-start"
          autoComplete="off"
          autoCapitalize="none"
        />
      </div>

      {/* Title */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-text-muted px-1">
          العنوان
        </label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="مثلاً: مقالة رائعة عن البرمجة"
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
          autoComplete="off"
        />
      </div>

      {/* Category */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-text-muted px-1">
          التصنيف
        </label>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(settings.linkCategoriesMap).map(
            ([key, val]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key as LinkCategory)}
                className={`flex flex-col items-center gap-1 py-2 rounded-xl border text-xs font-medium transition-colors ${
                  category === key
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-text-muted hover:border-primary/40"
                }`}
              >
                <span className="text-lg">{val.icon}</span>
                <span>{val.label}</span>
              </button>
            ),
          )}
        </div>
      </div>

      {/* Description — optional */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-text-muted px-1">
          وصف قصير{" "}
          <span className="font-normal opacity-60">(اختياري)</span>
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="لماذا حفظت هذا الرابط؟"
          rows={2}
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary resize-none"
        />
      </div>

      {/* Actions */}
      <div className="flex gap-2 pt-1">
        <button
          onClick={handleSave}
          disabled={!canSave || saving}
          className="flex-1 bg-primary text-white py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? "جارٍ الحفظ..." : "حفظ الرابط"}
        </button>
        <button
          onClick={onCancel}
          className="px-5 bg-border text-text-muted py-3 rounded-xl text-sm font-semibold transition-colors hover:text-text"
        >
          إلغاء
        </button>
      </div>
    </div>
  );
}

// ─── Filter Bar ───────────────────────────────────────────────────────────────

interface FilterBarProps {
  active: LinkCategory | "all";
  onChange: (cat: LinkCategory | "all") => void;
  counts: Partial<Record<LinkCategory | "all", number>>;
}

function FilterBar({ active, onChange, counts }: FilterBarProps) {
  const { settings } = useSettingsStore();
  const all = [
    { key: "all", label: "الكل", icon: "🔍" },
    ...Object.entries(settings.linkCategoriesMap).map(
      ([key, val]) => ({ key, ...val }),
    ),
  ];

  return (
    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none -mx-4 px-4">
      {all.map(({ key, label, icon }) => {
        const count = counts[key as LinkCategory | "all"] ?? 0;
        if (key !== "all" && count === 0) return null;
        return (
          <button
            key={key}
            onClick={() => onChange(key as LinkCategory | "all")}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors border ${
              active === key
                ? "bg-primary text-white border-primary"
                : "bg-surface border-border text-text-muted hover:border-primary/40"
            }`}
          >
            <span>{icon}</span>
            <span>{label}</span>
            {count > 0 && (
              <span
                className={`text-[10px] font-bold ${
                  active === key ? "opacity-80" : "opacity-50"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function LinksPage() {
  const { links, loadLinks, addLink, removeLink, markOpened } = useLinksStore();
  const { loadSettings } = useSettingsStore();
  const [isAdding, setIsAdding] = useState(false);
  const [filter, setFilter] = useState<LinkCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    loadLinks();
    loadSettings();
    // Opening the page clears the home-tile badge and restarts its
    // 20-hour clock (stored in IndexedDB).
    void markLinksPageOpened();
  }, [loadLinks, loadSettings]);

  const filtered = links.filter((l) => {
    const matchesFilter = filter === "all" || l.category === filter;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return matchesFilter;

    const matchesSearch =
      l.title.toLowerCase().includes(q) ||
      l.url.toLowerCase().includes(q) ||
      l.description?.toLowerCase().includes(q);

    return matchesFilter && matchesSearch;
  });

  const counts: Partial<Record<LinkCategory | "all", number>> = {
    all: links.length,
  };
  for (const link of links) {
    counts[link.category] = (counts[link.category] ?? 0) + 1;
  }

  return (
    <AppShell>
      <div className="p-4 space-y-4 max-w-lg mx-auto">
        {/* Page header */}
        <div className="pt-1 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">الروابط</h1>
            {links.length > 0 && (
              <p className="text-sm text-text-muted mt-0.5">
                {links.length} {links.length === 1 ? "رابط" : "روابط"}
              </p>
            )}
          </div>
          {!isAdding && (
            <button
              onClick={() => setIsAdding(true)}
              className="bg-primary/10 text-primary px-4 py-2 rounded-xl text-sm font-bold active:scale-95 transition-transform"
            >
              ➕ إضافة
            </button>
          )}
        </div>

        {/* Modal for Adding */}
        {isAdding && (
          <div className="fixed inset-0 z-100 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-200">
            <div className="w-full max-w-md animate-in zoom-in-95 duration-300">
              <AddLinkForm
                onAdd={addLink}
                onCancel={() => setIsAdding(false)}
              />
            </div>
          </div>
        )}

        {/* Search Bar */}
        {links.length > 0 && (
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="بحث في العناوين، الروابط أو الوصف..."
          />
        )}

        {/* Filter bar — only when there are links */}
        {links.length > 0 && (
          <FilterBar active={filter} onChange={setFilter} counts={counts} />
        )}

        {/* Links list */}
        {links.length === 0 ? (
          <EmptyState />
        ) : filtered.length === 0 ? (
          <div className="text-center py-10 text-text-muted">
            <p>لا توجد روابط في هذا التصنيف</p>
          </div>
        ) : (
          <div className="space-y-3 pb-4">
            {filtered.map((link) => (
              <LinkCard key={link.id} link={link} onDelete={removeLink} onOpen={markOpened} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
