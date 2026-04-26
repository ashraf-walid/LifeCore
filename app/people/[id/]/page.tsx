// app/people/[id]/page.tsx

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { usePeopleStore } from "@/features/people/store/people.store";
import AppShell from "@/components/layout/AppShell";
import { Person, PersonRelation } from "@/features/people/types";
import { RELATIONS_MAP as STATIC_RELATIONS } from "@/features/people/constants";
import { calculateAge } from "@/features/people/utils";
import { useSettingsStore } from "@/features/settings/store/settings.store";

export default function PersonDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { getPerson } = usePeopleStore();
  const { settings, loadSettings } = useSettingsStore();
  const [person, setPerson] = useState<Person | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    async function load() {
      if (typeof id === "string") {
        const p = await getPerson(id);
        if (p) {
          setPerson(p);
        } else {
          router.replace("/people");
        }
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

  return (
    <AppShell>
      <div className="max-w-lg mx-auto p-4 space-y-6">
        {/* Header / Top Action */}
        <button
          onClick={() => router.back()}
          className="flex items-center gap-2 text-text-muted hover:text-primary transition-colors text-sm font-medium"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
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
        <div className="grid gap-4">
          {/* Phone */}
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

          {/* BirthDate */}
          {person.birthDate && (
            <div className="bg-surface border border-border p-4 rounded-2xl flex items-center gap-4">
              <span className="text-2xl">🎂</span>
              <div>
                <p className="text-[10px] font-bold text-text-muted uppercase tracking-widest">تاريخ الميلاد</p>
                <div className="flex items-baseline gap-2">
                  <p className="text-lg font-bold">
                    {new Date(person.birthDate).toLocaleDateString("ar-EG", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </p>
                  {age && (
                    <span className="text-xs text-primary font-medium">({age})</span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Notes */}
          {person.notes && (
            <div className="bg-surface border border-border p-5 rounded-3xl space-y-3">
              <div className="flex items-center gap-2 text-text-muted">
                <span className="text-xl">📝</span>
                <h3 className="text-xs font-bold uppercase tracking-widest">ملاحظات ومعلومات</h3>
              </div>
              <p className="text-sm leading-relaxed text-text font-medium whitespace-pre-wrap">
                {person.notes}
              </p>
            </div>
          )}

          {/* Metadata */}
          <div className="mt-4 pt-6 border-t border-border flex justify-between items-center px-2">
            <div className="text-[10px] text-text-muted">
              تاريخ الإضافة: {new Date(person.createdAt).toLocaleDateString("ar-EG")}
            </div>
            <div className="text-[10px] text-text-muted">
              آخر تحديث: {new Date(person.updatedAt).toLocaleDateString("ar-EG")}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
