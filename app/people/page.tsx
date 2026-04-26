// app/people/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePeopleStore } from "@/features/people/store/people.store";
import AppShell from "@/components/layout/AppShell";
import { Person, PersonRelation } from "@/features/people/types";
import { RELATIONS_MAP as STATIC_RELATIONS } from "@/features/people/constants";
import { calculateAge } from "@/features/people/utils";
import { useSettingsStore } from "@/features/settings/store/settings.store";
import SearchBar from "@/components/ui/SearchBar";

// ─── Filter Component ───────────────────────────────────────────────────────

interface RelationFilterProps {
  active: PersonRelation | "all";
  onChange: (relation: PersonRelation | "all") => void;
  counts: Record<string, number>;
}

function RelationFilter({ active, onChange, counts }: RelationFilterProps) {
  const { settings } = useSettingsStore();
  const options =
    [
      { key: "all", label: "الكل", icon: "👥" },
      ...Object.entries(settings.relationsMap).map(([key, val]) => ({
        key: key as PersonRelation,
        ...val,
      })),
    ];

  return (
    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none -mx-4 px-4">
      {options.map((opt) => {
        const count = counts[opt.key] || 0;
        if (opt.key !== "all" && count === 0) return null;

        return (
          <button
            key={opt.key}
            onClick={() => onChange(opt.key as PersonRelation | "all")}
            className={`shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold transition-all border ${
              active === opt.key
                ? "bg-primary text-white border-primary shadow-md shadow-primary/20 scale-105"
                : "bg-surface border-border text-text-muted hover:border-primary/40"
            }`}
          >
            <span>{opt.icon}</span>
            <span>{opt.label}</span>
            <span
              className={`text-[10px] ${
                active === opt.key ? "opacity-80" : "opacity-40"
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-text-muted select-none">
      <span className="text-5xl mb-4">👥</span>
      <p className="text-base font-medium">لا يوجد أشخاص مضافون</p>
      <p className="text-sm mt-1 opacity-70">ابدأ بإضافة جهات الاتصال المهمة لك</p>
    </div>
  );
}

interface PersonCardProps {
  person: Person;
  onDelete: (id: string) => void;
  onEdit: (person: Person) => void;
}

function PersonCard({ person, onDelete, onEdit }: PersonCardProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDeletePress = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirming) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onDelete(person.id);
    } else {
      setConfirming(true);
      confirmTimer.current = setTimeout(() => setConfirming(false), 3000);
    }
  };

  const handleEditPress = (e: React.MouseEvent) => {
    e.stopPropagation();
    onEdit(person);
  };

  const handleCardClick = () => {
    router.push(`/people/${person.id}`);
  };

  const { settings } = useSettingsStore();

  useEffect(() => {
    return () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    };
  }, []);

  const rel = settings.relationsMap[person.relation] || STATIC_RELATIONS.other;
  const age = person.birthDate ? calculateAge(person.birthDate) : null;

  return (
    <div
      onClick={handleCardClick}
      className="bg-surface border border-border rounded-2xl p-4 transition-all active:scale-[0.98] cursor-pointer group"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-border flex items-center justify-center text-xl group-hover:scale-110 transition-transform">
            {rel.icon}
          </div>
          <div>
            <h2 className="font-bold text-base leading-snug group-hover:text-primary transition-colors">{person.name}</h2>
            <p className="text-xs text-text-muted">{rel.label}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-hidden">
          {!confirming && (
            <button
              onClick={handleEditPress}
              className="text-[11px] px-2.5 py-1 rounded-lg font-bold bg-primary/5 text-primary hover:bg-primary/10 transition-colors"
            >
              تعديل
            </button>
          )}
          <button
            onClick={handleDeletePress}
            className={`shrink-0 text-[11px] px-2.5 py-1 rounded-lg font-bold transition-colors ${
              confirming
                ? "bg-red-500 text-white"
                : "text-text-muted hover:text-red-400 hover:bg-red-400/10"
            }`}
          >
            {confirming ? "تأكيد؟" : "حذف"}
          </button>
        </div>
      </div>

      {(person.phone || person.birthDate) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 pt-3 border-t border-border/50">
          {person.phone && (
            <div className="flex items-center gap-1.5 text-xs text-primary font-medium">
              <span>📞</span>
              <span>{person.phone}</span>
            </div>
          )}
          {person.birthDate && (
            <div className="flex items-center gap-1.5 text-xs text-text-muted">
              <span>🎂</span>
              <span>
                {new Date(person.birthDate).toLocaleDateString("ar-EG", {
                  day: "numeric",
                  month: "short",
                })}
              </span>
            </div>
          )}
          {age && (
            <div className="flex items-center gap-1.5 text-[10px] text-text-muted opacity-80">
              <span>⏳</span>
              <span>{age}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PersonForm({
  initialData,
  onSave,
  onCancel,
}: {
  initialData?: Person;
  onSave: (
    name: string,
    relation: PersonRelation,
    phone: string,
    birthDate: string,
    notes: string,
  ) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialData?.name || "");
  const [relation, setRelation] = useState<PersonRelation>(
    initialData?.relation || "other",
  );
  const [phone, setPhone] = useState(initialData?.phone || "");
  const [birthDate, setBirthDate] = useState(initialData?.birthDate || "");
  const [notes, setNotes] = useState(initialData?.notes || "");
  const [saving, setSaving] = useState(false);

  const { settings } = useSettingsStore();

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onSave(name.trim(), relation, phone.trim(), birthDate, notes.trim());
      onCancel();
    } finally {
      setSaving(false);
    }
  };

  const age = birthDate ? calculateAge(birthDate) : null;

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 space-y-4 shadow-xl">
      <div className="flex items-center justify-between border-b border-border pb-2 mb-2">
        <h3 className="font-bold text-sm">
          {initialData ? "تعديل المعلومات" : "إضافة شخص جديد"}
        </h3>
        {initialData && (
          <div className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-bold">
            وضع التعديل
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">الاسم</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="مثلاً: أحمد خالد"
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <label className="text-xs font-bold text-text-muted px-1">
            العلاقة
          </label>
          <select
            value={relation}
            onChange={(e) => setRelation(e.target.value as PersonRelation)}
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary appearance-none"
          >
            {Object.entries(settings.relationsMap).map(([key, value]) => (
              <option key={key} value={key}>
                {value.icon} {value.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <label className="text-xs font-bold text-text-muted px-1">
            الهاتف (اختياري)
          </label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01234..."
            dir="ltr"
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary text-start"
          />
        </div>
      </div>

      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">
          تاريخ الميلاد
        </label>
        <input
          type="date"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
        />
        {age && (
          <div className="text-[11px] text-primary font-medium px-1 flex items-center gap-1.5">
            <span>⏳ العمر الحالي:</span>
            <span>{age}</span>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">
          ملاحظات إضافية
        </label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="اكتب أي معلومات إضافية..."
          rows={3}
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary resize-none"
        />
      </div>

      <div className="flex gap-2 pt-2">
        <button
          onClick={handleSave}
          disabled={!name.trim() || saving}
          className="flex-1 bg-primary text-white py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-50"
        >
          {saving ? "جارٍ الحفظ..." : "حفظ المعلومات"}
        </button>
        <button
          onClick={onCancel}
          className="px-6 bg-border text-text-muted py-3 rounded-xl text-sm font-semibold"
        >
          إلغاء
        </button>
      </div>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function PeoplePage() {
  const { people, loadPeople, addPerson, updatePerson, removePerson } =
    usePeopleStore();
  const { loadSettings } = useSettingsStore();

  const [editingPerson, setEditingPerson] = useState<Person | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [filter, setFilter] = useState<PersonRelation | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    loadPeople();
    loadSettings();
  }, [loadPeople, loadSettings]);

  const counts: Record<string, number> = { all: people.length };
  people.forEach((p) => {
    counts[p.relation] = (counts[p.relation] || 0) + 1;
  });

  const filtered = people.filter((p) => {
    const matchesFilter = filter === "all" || p.relation === filter;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return matchesFilter;

    const matchesSearch =
      p.name.toLowerCase().includes(q) ||
      p.phone?.toLowerCase().includes(q) ||
      p.notes?.toLowerCase().includes(q);

    return matchesFilter && matchesSearch;
  });

  const handleAdd = async (
    name: string,
    relation: PersonRelation,
    phone: string,
    birthDate: string,
    notes: string,
  ) => {
    await addPerson(name, relation, phone, birthDate, notes);
    setIsAdding(false);
  };

  const handleUpdate = async (
    name: string,
    relation: PersonRelation,
    phone: string,
    birthDate: string,
    notes: string,
  ) => {
    if (!editingPerson) return;
    await updatePerson({
      ...editingPerson,
      name,
      relation,
      phone,
      birthDate,
      notes,
    });
    setEditingPerson(null);
  };

  return (
    <AppShell>
      <div className="p-4 space-y-5 max-w-lg mx-auto">
        <div className="pt-1 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">الأشخاص</h1>
            {people.length > 0 && (
              <p className="text-sm text-text-muted mt-0.5">
                {people.length} {people.length === 1 ? "شخص" : "أشخاص"}
              </p>
            )}
          </div>
          {!isAdding && !editingPerson && (
            <button
              onClick={() => setIsAdding(true)}
              className="bg-primary/10 text-primary px-4 py-2 rounded-xl text-sm font-bold active:scale-95 transition-transform"
            >
              ➕ إضافة
            </button>
          )}
        </div>

        {/* Modal for Adding/Editing */}
        {(isAdding || editingPerson) && (
          <div className="fixed inset-0 z-100 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-200">
            <div className="w-full max-w-md animate-in zoom-in-95 duration-300">
              <PersonForm
                initialData={editingPerson || undefined}
                onSave={editingPerson ? handleUpdate : handleAdd}
                onCancel={() => {
                  setIsAdding(false);
                  setEditingPerson(null);
                }}
              />
            </div>
          </div>
        )}

        {/* Search Bar */}
        {people.length > 0 && (
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="بحث بالاسم، الهاتف أو الملاحظات..."
          />
        )}

        {/* Filter bar */}
        {people.length > 0 && (
          <RelationFilter
            active={filter}
            onChange={setFilter}
            counts={counts}
          />
        )}

        {people.length === 0 ? (
          <EmptyState />
        ) : filtered.length === 0 ? (
          <div className="text-center py-20 text-text-muted">
            <p className="text-sm">لا يوجد أشخاص في هذا التصنيف</p>
          </div>
        ) : (
          <div className="space-y-3 pb-4">
            {filtered.map((person) => (
              <PersonCard
                key={person.id}
                person={person}
                onDelete={removePerson}
                onEdit={setEditingPerson}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
