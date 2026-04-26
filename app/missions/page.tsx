// app/missions/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { useMissionsStore } from "@/features/missions/store/missions.store";
import AppShell from "@/components/layout/AppShell";
import { Mission, MissionPriority } from "@/features/missions/types";
import SearchBar from "@/components/ui/SearchBar";

// ─── Helpers ────────────────────────────────────────────────────────────────

const PRIORITY_MAP: Record<
  MissionPriority,
  { label: string; color: string; bg: string }
> = {
  high:   { label: "عالية",    color: "text-red-500",    bg: "bg-red-500/10"    },
  medium: { label: "متوسطة",   color: "text-amber-500",  bg: "bg-amber-500/10"  },
  low:    { label: "منخفضة",   color: "text-green-500",  bg: "bg-green-500/10"  },
};

function formatDueDate(ts: number): { text: string; overdue: boolean } {
  const now = Date.now();
  const diff = ts - now;
  const overdue = diff < 0;
  const absDays = Math.ceil(Math.abs(diff) / 86_400_000);

  if (absDays === 0) return { text: "اليوم", overdue: false };
  if (overdue) return { text: `منذ ${absDays} يوم`, overdue: true };
  if (absDays === 1) return { text: "غداً", overdue: false };
  if (absDays < 7)  return { text: `بعد ${absDays} أيام`, overdue: false };

  return {
    text: new Date(ts).toLocaleDateString("ar-EG", {
      day: "numeric",
      month: "short",
    }),
    overdue: false,
  };
}

// ─── Empty State ─────────────────────────────────────────────────────────────

function EmptyState({ completed }: { completed: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 text-text-muted select-none">
      <span className="text-4xl mb-3">{completed ? "🏆" : "🎯"}</span>
      <p className="text-sm font-medium">
        {completed ? "لا توجد مهام مكتملة" : "لا توجد مهام مستمرة"}
      </p>
      <p className="text-xs mt-1 opacity-60">
        {completed ? "أكمل مهمة لتظهر هنا" : "أضف مهمتك الأولى أعلاه"}
      </p>
    </div>
  );
}

// ─── Mission Card ─────────────────────────────────────────────────────────────

interface MissionCardProps {
  mission: Mission;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

function MissionCard({ mission, onToggle, onDelete }: MissionCardProps) {
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCompleted = !!mission.completedAt;
  const pri = PRIORITY_MAP[mission.priority];

  const handleDeletePress = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirming) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onDelete(mission.id);
    } else {
      setConfirming(true);
      confirmTimer.current = setTimeout(() => setConfirming(false), 3000);
    }
  };

  useEffect(() => {
    return () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    };
  }, []);

  const due = mission.dueDate ? formatDueDate(mission.dueDate) : null;

  return (
    <div
      onClick={() => onToggle(mission.id)}
      className={`rounded-2xl p-4 border transition-all cursor-pointer active:scale-[0.99] ${
        isCompleted
          ? "bg-surface/50 border-border/50 opacity-70"
          : "bg-surface border-border"
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Checkbox */}
        <div
          className={`mt-0.5 w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors ${
            isCompleted
              ? "bg-primary border-primary"
              : "border-border"
          }`}
        >
          {isCompleted && (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="white"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-3 h-3"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <p
            className={`font-semibold text-sm leading-snug ${
              isCompleted ? "line-through text-text-muted" : ""
            }`}
          >
            {mission.title}
          </p>

          {mission.description && !isCompleted && (
            <p className="text-xs text-text-muted mt-1 leading-relaxed line-clamp-2">
              {mission.description}
            </p>
          )}

          {/* Badges row */}
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {/* Priority */}
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${pri.color} ${pri.bg}`}
            >
              {pri.label}
            </span>

            {/* Due date */}
            {due && !isCompleted && (
              <span
                className={`text-[10px] font-medium ${
                  due.overdue ? "text-red-500" : "text-text-muted"
                }`}
              >
                📅 {due.text}
              </span>
            )}

            {/* Completed at */}
            {isCompleted && mission.completedAt && (
              <span className="text-[10px] text-text-muted">
                ✅ {new Date(mission.completedAt).toLocaleDateString("ar-EG", {
                  day: "numeric",
                  month: "short",
                })}
              </span>
            )}
          </div>
        </div>

        {/* Delete */}
        <button
          onClick={handleDeletePress}
          className={`shrink-0 text-xs px-2 py-1 rounded-lg font-medium transition-colors ${
            confirming
              ? "bg-red-500 text-white"
              : "text-text-muted hover:text-red-400 hover:bg-red-400/10"
          }`}
        >
          {confirming ? "تأكيد؟" : "حذف"}
        </button>
      </div>
    </div>
  );
}

// ─── Add Mission Form ─────────────────────────────────────────────────────────

function AddMissionForm({
  onAdd,
  onCancel,
}: {
  onAdd: (
    title: string,
    priority: MissionPriority,
    description?: string,
    dueDate?: number,
  ) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<MissionPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => titleRef.current?.focus(), 150);
    return () => clearTimeout(timer);
  }, []);

  const handleSave = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onAdd(
        title.trim(),
        priority,
        description.trim() || undefined,
        dueDate ? new Date(dueDate).getTime() : undefined,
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
        <h3 className="font-bold text-sm">إضافة مهمة جديدة</h3>
      </div>
      {/* Title */}
      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">المهمة</label>
        <input
          ref={titleRef}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="مثلاً: إنهاء تقرير العمل"
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
        />
      </div>

      {/* Description */}
      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">التفاصيل (اختياري)</label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="أي تفاصيل إضافية..."
          rows={2}
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary resize-none"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {/* Priority */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-text-muted px-1">الأولوية</label>
          <div className="flex flex-col gap-1.5">
            {(Object.entries(PRIORITY_MAP) as [MissionPriority, typeof PRIORITY_MAP[MissionPriority]][]).map(
              ([key, val]) => (
                <label
                  key={key}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-xs font-semibold transition-colors ${
                    priority === key
                      ? `${val.bg} ${val.color} border-current/30`
                      : "border-border text-text-muted"
                  }`}
                >
                  <input
                    type="radio"
                    name="priority"
                    value={key}
                    checked={priority === key}
                    onChange={() => setPriority(key)}
                    className="hidden"
                  />
                  {val.label}
                </label>
              ),
            )}
          </div>
        </div>

        {/* Due Date */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-text-muted px-1">الموعد النهائي</label>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="flex gap-2 pt-1">
        <button
          onClick={handleSave}
          disabled={!title.trim() || saving}
          className="flex-1 bg-primary text-white py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-50"
        >
          {saving ? "جارٍ الحفظ..." : "حفظ"}
        </button>
        <button
          onClick={onCancel}
          className="px-6 bg-border text-text-muted py-3 rounded-xl text-sm font-semibold transition-colors hover:text-text"
        >
          إلغاء
        </button>
      </div>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function MissionsPage() {
  const { missions, loading, loadMissions, addMission, toggleMission, removeMission } =
    useMissionsStore();

  const [isAdding, setIsAdding] = useState(false);
  const [activeTab, setActiveTab] = useState<"pending" | "completed">("pending");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    loadMissions();
  }, [loadMissions]);

  const q = searchQuery.toLowerCase().trim();
  const filterMissions = (list: Mission[]) => {
    if (!q) return list;
    return list.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.description?.toLowerCase().includes(q),
    );
  };

  const pending = filterMissions(missions.filter((m) => !m.completedAt));
  const completed = filterMissions(missions.filter((m) => !!m.completedAt));
  const shown = activeTab === "pending" ? pending : completed;

  return (
    <AppShell>
      <div className="p-4 space-y-5 max-w-lg mx-auto">
        {/* Header */}
        <div className="pt-1 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">المهام</h1>
            {!loading && (
              <p className="text-sm text-text-muted mt-0.5">
                {pending.length} مستمرة · {completed.length} مكتملة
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
              <AddMissionForm
                onAdd={addMission}
                onCancel={() => setIsAdding(false)}
              />
            </div>
          </div>
        )}

        {/* Search Bar */}
        {missions.length > 0 && (
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="بحث في المهام..."
          />
        )}

        {/* Tabs */}
        <div className="flex gap-2 bg-surface border border-border rounded-2xl p-1">
          {[
            { key: "pending",   label: "مستمرة",  count: pending.length   },
            { key: "completed", label: "مكتملة",  count: completed.length },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as "pending" | "completed")}
              className={`flex-1 py-2 rounded-xl text-sm font-semibold transition-all ${
                activeTab === tab.key
                  ? "bg-primary text-white shadow-sm"
                  : "text-text-muted"
              }`}
            >
              {tab.label}
              {tab.count > 0 && (
                <span
                  className={`mr-1.5 text-xs font-bold px-1.5 py-0.5 rounded-full ${
                    activeTab === tab.key
                      ? "bg-white/20"
                      : "bg-border"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* List */}
        {loading ? (
          <div className="flex justify-center py-10 text-text-muted">
            <span className="text-sm animate-pulse">جارٍ تحميل البيانات...</span>
          </div>
        ) : shown.length === 0 ? (
          <EmptyState completed={activeTab === "completed"} />
        ) : (
          <div className="space-y-3 pb-4">
            {shown.map((mission) => (
              <MissionCard
                key={mission.id}
                mission={mission}
                onToggle={toggleMission}
                onDelete={removeMission}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
