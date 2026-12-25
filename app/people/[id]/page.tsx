// app/people/[id]/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { usePeopleStore } from "@/features/people/store/people.store";
import { usePeopleEventsStore } from "@/features/people/store/people-events.store";
import AppShell from "@/components/layout/AppShell";
import { Person, PersonEvent } from "@/features/people/types";
import { RELATIONS_MAP as STATIC_RELATIONS } from "@/features/people/constants";
import { calculateAge } from "@/features/people/utils";
import { useSettingsStore } from "@/features/settings/store/settings.store";

// ─── Event Form ───────────────────────────────────────────────────────────────

const QUICK_ICONS = ["📋", "🏥", "💊", "💉", "🦷", "👁️", "🎓", "✈️", "💼", "🎉", "📅", "⚕️"];
const TODAY = new Date().toISOString().split("T")[0];

function EventFormModal({
  personId,
  initialData,
  onClose,
}: {
  personId: string;
  initialData?: PersonEvent;
  onClose: () => void;
}) {
  const { addEvent, updateEvent } = usePeopleEventsStore();
  const [title, setTitle] = useState(initialData?.title || "");
  const [date, setDate] = useState(initialData?.date || TODAY);
  const [description, setDescription] = useState(initialData?.description || "");
  const [icon, setIcon] = useState(initialData?.icon || "📋");
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => titleRef.current?.focus(), 120);
  }, []);

  const handleSave = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      if (initialData) {
        await updateEvent(initialData.id, {
          title: title.trim(),
          date,
          description: description.trim() || undefined,
          icon,
        });
      } else {
        await addEvent(personId, title.trim(), date, description.trim() || undefined, icon);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-[2px] animate-in fade-in duration-200">
      <div className="w-full max-w-md bg-surface border border-border rounded-2xl p-5 space-y-4 shadow-2xl animate-in zoom-in-95 duration-300">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h3 className="font-bold text-base">{initialData ? "تعديل الحدث" : "إضافة حدث جديد"}</h3>
          <button onClick={onClose} className="text-text-muted hover:text-text transition-colors text-xl leading-none">×</button>
        </div>

        {/* Icon picker */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-text-muted px-1">الأيقونة</label>
          <div className="flex flex-wrap gap-2">
            {QUICK_ICONS.map((ic) => (
              <button
                key={ic}
                onClick={() => setIcon(ic)}
                className={`w-9 h-9 rounded-xl text-lg flex items-center justify-center transition-all ${
                  icon === ic
                    ? "bg-primary/20 ring-2 ring-primary scale-110"
                    : "bg-bg border border-border hover:border-primary/40"
                }`}
              >
                {ic}
              </button>
            ))}
          </div>
        </div>

        {/* Title */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-text-muted px-1">عنوان الحدث</label>
          <input
            ref={titleRef}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثلاً: كشف عند دكتور أحمد"
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
          />
        </div>

        {/* Date */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-text-muted px-1">التاريخ</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary"
          />
          {date > TODAY && (
            <p className="text-[11px] text-primary font-medium px-1 flex items-center gap-1">
              📌 سيظهر هذا الحدث كتذكير في الصفحة الرئيسية
            </p>
          )}
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-text-muted px-1">
            ملاحظات <span className="font-normal opacity-60">(اختياري)</span>
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="أي تفاصيل إضافية..."
            rows={2}
            className="w-full bg-bg border border-border rounded-xl p-3 text-sm outline-none focus:border-primary resize-none"
          />
        </div>

        {/* Actions */}
        <div className="flex gap-2 pt-1">
          <button
            onClick={handleSave}
            disabled={!title.trim() || saving}
            className="flex-1 bg-primary text-white py-3 rounded-xl text-sm font-semibold active:scale-95 transition-all disabled:opacity-50"
          >
            {saving ? "جارٍ الحفظ..." : "حفظ الحدث"}
          </button>
          <button
            onClick={onClose}
            className="px-5 bg-border text-text-muted py-3 rounded-xl text-sm font-semibold"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Event Card ───────────────────────────────────────────────────────────────

function EventCard({
  event,
  onEdit,
  onDelete,
}: {
  event: PersonEvent;
  onEdit: (event: PersonEvent) => void;
  onDelete: (id: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPast = event.date < TODAY;
  const isToday = event.date === TODAY;

  const handleDelete = () => {
    if (confirming) {
      if (timerRef.current) clearTimeout(timerRef.current);
      onDelete(event.id);
    } else {
      setConfirming(true);
      timerRef.current = setTimeout(() => setConfirming(false), 3000);
    }
  };

  const formatted = new Date(event.date + "T00:00:00").toLocaleDateString("ar-EG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className={`relative bg-surface border rounded-2xl p-4 space-y-2 transition-all ${
      isToday
        ? "border-primary/60 bg-primary/5"
        : isPast
        ? "border-border opacity-75"
        : "border-amber-400/40 bg-amber-500/5"
    }`}>
      <div className="flex items-start gap-3">
        <span className="text-2xl shrink-0 mt-0.5">{event.icon || "📋"}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-0.5">
            <p className="font-bold text-sm leading-snug">{event.title}</p>
            {!isPast && !isToday && (
              <span className="shrink-0 text-[10px] font-bold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-full">
                قادم
              </span>
            )}
            {isToday && (
              <span className="shrink-0 text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                اليوم
              </span>
            )}
          </div>
          <p className={`text-[11px] mt-0.5 ${isPast ? "text-text-muted" : "text-amber-500 font-medium"}`}>
            {formatted}
          </p>
          {event.description && (
            <p className="text-xs text-text-muted mt-1.5 leading-relaxed">
              {event.description}
            </p>
          )}
        </div>
        <div className="shrink-0 flex flex-col gap-1 items-end">
          <button
            onClick={() => onEdit(event)}
            className="text-[11px] px-2.5 py-1 rounded-lg font-bold transition-colors text-text-muted hover:text-primary hover:bg-primary/10"
          >
            تعديل
          </button>
          <button
            onClick={handleDelete}
            className={`text-[11px] px-2.5 py-1 rounded-lg font-bold transition-colors ${
              confirming
                ? "bg-red-500 text-white"
                : "text-text-muted hover:text-red-400 hover:bg-red-400/10"
            }`}
          >
            {confirming ? "تأكيد؟" : "حذف"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PersonDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { getPerson } = usePeopleStore();
  const { settings, loadSettings } = useSettingsStore();
  const { events, loadEvents, removeEvent } = usePeopleEventsStore();
  const [person, setPerson] = useState<Person | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [editingEvent, setEditingEvent] = useState<PersonEvent | null>(null);
  const [eventTab, setEventTab] = useState<"upcoming" | "past">("upcoming");

  useEffect(() => { loadSettings(); }, [loadSettings]);

  useEffect(() => {
    if (typeof id === "string") {
      loadEvents(id);
    }
  }, [id, loadEvents]);

  useEffect(() => {
    async function load() {
      if (typeof id === "string") {
        const p = await getPerson(id);
        if (p) setPerson(p);
        else router.replace("/people");
      }
      setLoading(false);
    }
    load();
  }, [id, getPerson, router]);

  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="animate-pulse flex flex-col items-center gap-4">
            <div className="w-20 h-20 bg-border rounded-full" />
            <div className="h-4 w-32 bg-border rounded" />
          </div>
        </div>
      </AppShell>
    );
  }

  if (!person) return null;

  const rel = settings.relationsMap[person.relation] || STATIC_RELATIONS.other;
  const age = person.birthDate ? calculateAge(person.birthDate) : null;

  const upcomingEvents = events.filter((e) => e.date >= TODAY);
  const pastEvents = events.filter((e) => e.date < TODAY);
  const displayedEvents = eventTab === "upcoming" ? upcomingEvents : pastEvents;

  return (
    <AppShell>
      {(showAddEvent || editingEvent) && (
        <EventFormModal
          personId={person.id}
          initialData={editingEvent || undefined}
          onClose={() => {
            setShowAddEvent(false);
            setEditingEvent(null);
          }}
        />
      )}

      <div className="max-w-lg mx-auto p-4 space-y-6">
        {/* Back button */}
        <button
          onClick={() => router.back()}
          className="flex items-center gap-2 text-text-muted hover:text-primary transition-colors text-sm font-medium"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 18 6-6-6-6" />
          </svg>
          رجوع
        </button>

        {/* Profile Header */}
        <div className="flex flex-col items-center text-center space-y-4 pt-4">
          <div className="w-24 h-24 rounded-full bg-surface border-4 border-primary/20 shadow-xl flex items-center justify-center text-4xl">
            {rel.icon}
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight">{person.name}</h1>
            <p className="text-primary font-bold text-sm bg-primary/10 px-4 py-1 rounded-full mt-2 inline-block">
              {rel.label}
            </p>
          </div>
        </div>

        {/* Info Grid */}
        <div className="grid gap-3">
          {person.phone && (
            <a
              href={`tel:${person.phone}`}
              className="bg-surface border border-border p-4 rounded-2xl flex items-center justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center gap-4">
                <span className="text-2xl">📞</span>
                <div>
                  <p className="text-[10px] font-bold text-text-muted uppercase tracking-widest">رقم الهاتف</p>
                  <p className="text-lg font-mono font-bold text-primary">{person.phone}</p>
                </div>
              </div>
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted opacity-50"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>
            </a>
          )}

          {person.birthDate && (
            <div className="bg-surface border border-border p-4 rounded-2xl flex items-center gap-4">
              <span className="text-2xl">🎂</span>
              <div>
                <p className="text-[10px] font-bold text-text-muted uppercase tracking-widest">تاريخ الميلاد</p>
                <div className="flex items-baseline gap-2">
                  <p className="text-lg font-bold">
                    {new Date(person.birthDate).toLocaleDateString("ar-EG", {
                      day: "numeric", month: "long", year: "numeric",
                    })}
                  </p>
                  {age && <span className="text-xs text-primary font-medium">({age})</span>}
                </div>
              </div>
            </div>
          )}

          {person.notes && (
            <div className="bg-surface border border-border p-5 rounded-2xl space-y-2">
              <div className="flex items-center gap-2 text-text-muted">
                <span className="text-lg">📝</span>
                <h3 className="text-xs font-bold uppercase tracking-widest">ملاحظات</h3>
              </div>
              <p className="text-sm leading-relaxed text-text font-medium whitespace-pre-wrap">
                {person.notes}
              </p>
            </div>
          )}
        </div>

        {/* ─── Events Section ─────────────────────────────────────────────── */}
        <div className="space-y-3">
          {/* Section header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="font-bold text-base">📅 الأحداث</h2>
              {upcomingEvents.length > 0 && (
                <span className="text-[10px] font-bold bg-amber-500/20 text-amber-500 px-2 py-0.5 rounded-full">
                  {upcomingEvents.length} قادم
                </span>
              )}
            </div>
            <button
              onClick={() => setShowAddEvent(true)}
              className="bg-primary/10 text-primary px-3 py-1.5 rounded-xl text-xs font-bold active:scale-95 transition-transform"
            >
              ➕ إضافة
            </button>
          </div>

          {/* Tabs */}
          {events.length > 0 && (
            <div className="flex bg-surface border border-border rounded-xl p-1 gap-1">
              <button
                onClick={() => setEventTab("upcoming")}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
                  eventTab === "upcoming"
                    ? "bg-primary text-white shadow-sm"
                    : "text-text-muted"
                }`}
              >
                القادمة {upcomingEvents.length > 0 && `(${upcomingEvents.length})`}
              </button>
              <button
                onClick={() => setEventTab("past")}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
                  eventTab === "past"
                    ? "bg-primary text-white shadow-sm"
                    : "text-text-muted"
                }`}
              >
                السجل {pastEvents.length > 0 && `(${pastEvents.length})`}
              </button>
            </div>
          )}

          {/* Events list */}
          {events.length === 0 ? (
            <div className="text-center py-10 text-text-muted bg-surface border border-border border-dashed rounded-2xl">
              <p className="text-3xl mb-2">📅</p>
              <p className="text-sm font-medium">لا توجد أحداث مضافة بعد</p>
              <p className="text-xs opacity-60 mt-1">أضف مواعيد أو تذكيرات مرتبطة بهذا الشخص</p>
            </div>
          ) : displayedEvents.length === 0 ? (
            <div className="text-center py-8 text-text-muted">
              <p className="text-sm">{eventTab === "upcoming" ? "لا يوجد أحداث قادمة" : "لا يوجد سجل أحداث سابقة"}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {displayedEvents.map((event) => (
                <EventCard 
                  key={event.id} 
                  event={event} 
                  onEdit={setEditingEvent}
                  onDelete={removeEvent} 
                />
              ))}
            </div>
          )}
        </div>

        {/* Metadata */}
        {/* <div className="pt-4 border-t border-border flex justify-between items-center px-1 pb-4">
          <div className="text-[10px] text-text-muted">
            تاريخ الإضافة: {new Date(person.createdAt).toLocaleDateString("ar-EG")}
          </div>
          <div className="text-[10px] text-text-muted">
            آخر تحديث: {new Date(person.updatedAt).toLocaleDateString("ar-EG")}
          </div>
        </div> */}
      </div>
    </AppShell>
  );
}
