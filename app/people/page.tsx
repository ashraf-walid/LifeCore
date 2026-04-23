// app/people/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { usePeopleStore } from "@/features/people/store/people.store";
import AppShell from "@/components/layout/AppShell";
import { Person, PersonRelation } from "@/features/people/types";

// ─── Helpers ────────────────────────────────────────────────────────────────

const RELATIONS_MAP: Record<PersonRelation, { label: string; icon: string }> = {
  family: { label: "عائلة", icon: "🏠" },
  friend: { label: "صديق", icon: "🤝" },
  coworker: { label: "زميل عمل", icon: "💼" },
  other: { label: "آخر", icon: "👤" },
};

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
}

function PersonCard({ person, onDelete }: PersonCardProps) {
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDeletePress = () => {
    if (confirming) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onDelete(person.id);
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

  const rel = RELATIONS_MAP[person.relation];

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 transition-colors">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-border flex items-center justify-center text-xl">
            {rel.icon}
          </div>
          <div>
            <h2 className="font-bold text-base leading-snug">{person.name}</h2>
            <p className="text-xs text-text-muted">{rel.label}</p>
          </div>
        </div>

        <button
          onClick={handleDeletePress}
          className={`shrink-0 text-xs px-3 py-1 rounded-lg font-medium transition-colors ${
            confirming ? "bg-red-500 text-white" : "text-text-muted hover:text-red-400 hover:bg-red-400/10"
          }`}
        >
          {confirming ? "تأكيد؟" : "حذف"}
        </button>
      </div>

      {(person.phone || person.notes) && (
        <div className="space-y-2 mt-4 pt-4 border-t border-border">
          {person.phone && (
            <div className="flex items-center gap-2 text-sm text-primary font-medium">
              <span>📞</span>
              <a href={`tel:${person.phone}`} className="hover:underline">
                {person.phone}
              </a>
            </div>
          )}
          {person.birthDate && (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              <span>🎂</span>
              <span>{new Date(person.birthDate).toLocaleDateString("ar-EG", { day: 'numeric', month: 'long', year: 'numeric' })}</span>
            </div>
          )}
          {person.notes && (
            <p className="text-text-muted text-sm leading-relaxed whitespace-pre-wrap italic opacity-80 pt-1">
              {person.notes}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function AddPersonForm({
  onAdd,
}: {
  onAdd: (
    name: string,
    relation: PersonRelation,
    phone: string,
    birthDate: string,
    notes: string,
  ) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [relation, setRelation] = useState<PersonRelation>("other");
  const [phone, setPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const handleSave = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onAdd(name.trim(), relation, phone.trim(), birthDate, notes.trim());
      setName("");
      setPhone("");
      setBirthDate("");
      setNotes("");
      setRelation("other");
      setIsOpen(false);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="w-full py-4 rounded-2xl border-2 border-dashed border-border text-text-muted hover:border-primary/50 hover:text-primary transition-all font-medium"
      >
        ➕ إضافة شخص جديد
      </button>
    );
  }

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 space-y-4">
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
          <label className="text-xs font-bold text-text-muted px-1">العلاقة</label>
          <select
            value={relation}
            onChange={(e) => setRelation(e.target.value as PersonRelation)}
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary appearance-none"
          >
            {Object.entries(RELATIONS_MAP).map(([key, value]) => (
              <option key={key} value={key}>{value.icon} {value.label}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <label className="text-xs font-bold text-text-muted px-1">الهاتف (اختياري)</label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="01234..."
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">تاريخ الميلاد</label>
        <input
          type="date"
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
        />
      </div>

      <div className="space-y-2">
        <label className="text-xs font-bold text-text-muted px-1">ملاحظات إضافية</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="اكتب أي معلومات إضافية..."
          rows={2}
          className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary resize-none"
        />
      </div>

      <div className="flex gap-2 pt-2">
        <button
          onClick={handleSave}
          disabled={!name.trim() || saving}
          className="flex-1 bg-primary text-white py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-50"
        >
          {saving ? "جارٍ الحفظ..." : "حفظ"}
        </button>
        <button
          onClick={() => setIsOpen(false)}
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
  const { people, loadPeople, addPerson, removePerson } = usePeopleStore();

  useEffect(() => {
    loadPeople();
  }, [loadPeople]);

  return (
    <AppShell>
      <div className="p-4 space-y-5 max-w-lg mx-auto">
        <div className="pt-1">
          <h1 className="text-xl font-bold">الأشخاص</h1>
          {people.length > 0 && (
            <p className="text-sm text-text-muted mt-0.5">
              {people.length} {people.length === 1 ? "شخص" : "أشخاص"}
            </p>
          )}
        </div>

        <AddPersonForm onAdd={addPerson} />

        {people.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="space-y-3 pb-4">
            {people.map((person) => (
              <PersonCard key={person.id} person={person} onDelete={removePerson} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
