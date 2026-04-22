// app/notes/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { useNotesStore } from "@/features/notes/store/notes.store";
import AppShell from "@/components/layout/AppShell";
import { Note } from "@/features/notes/types";

// ─── Helpers ────────────────────────────────────────────────────────────────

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

// ─── Sub-components ─────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-text-muted select-none">
      <span className="text-5xl mb-4">📝</span>
      <p className="text-base font-medium">لا توجد ملاحظات بعد</p>
      <p className="text-sm mt-1 opacity-70">ابدأ بكتابة أول ملاحظة لك</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

interface NoteCardProps {
  note: Note;
  onDelete: (id: string) => void;
}

function NoteCard({ note, onDelete }: NoteCardProps) {
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleDeletePress = () => {
    if (confirming) {
      // Second tap — actually delete
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onDelete(note.id);
    } else {
      // First tap — ask for confirmation, auto-reset after 3 s
      setConfirming(true);
      confirmTimer.current = setTimeout(() => setConfirming(false), 3000);
    }
  };

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    };
  }, []);

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 transition-colors">
      {/* Title row */}
      <div className="flex items-start justify-between gap-3 mb-2">
        <h2 className="font-bold text-base leading-snug flex-1">
          {note.title}
        </h2>

        <button
          onClick={handleDeletePress}
          aria-label={confirming ? "تأكيد الحذف" : "حذف الملاحظة"}
          className={`shrink-0 text-xs px-3 py-1 rounded-lg font-medium transition-colors ${
            confirming
              ? "bg-red-500 text-white"
              : "text-text-muted hover:text-red-400 hover:bg-red-400/10"
          }`}
        >
          {confirming ? "تأكيد؟" : "حذف"}
        </button>
      </div>

      {/* Content */}
      {note.content ? (
        <p className="text-text-muted text-sm leading-relaxed whitespace-pre-wrap line-clamp-4">
          {note.content}
        </p>
      ) : null}

      {/* Date */}
      <p className="mt-3 text-[11px] text-text-muted/50">
        {formatDate(note.createdAt)}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

interface AddNoteFormProps {
  onAdd: (title: string, content: string) => Promise<void>;
}

function AddNoteForm({ onAdd }: AddNoteFormProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const canSave = title.trim().length > 0;

  const handleSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      await onAdd(title.trim(), content.trim());
      setTitle("");
      setContent("");
      titleRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Ctrl/Cmd + Enter → save
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      handleSave();
    }
  };

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 space-y-3">
      {/* Title input */}
      <input
        ref={titleRef}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="العنوان"
        className="w-full bg-transparent text-base font-semibold placeholder:text-text-muted/60 outline-none"
        autoComplete="off"
      />

      {/* Divider */}
      <div className="border-t border-border" />

      {/* Content textarea */}
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="اكتب ملاحظتك هنا..."
        rows={4}
        className="w-full bg-transparent text-sm text-text-muted placeholder:text-text-muted/60 outline-none resize-none leading-relaxed"
      />

      {/* Save button */}
      <button
        onClick={handleSave}
        disabled={!canSave || saving}
        className={`w-full py-3 rounded-xl text-sm font-semibold transition-all active:scale-95 ${
          canSave
            ? "bg-primary text-white"
            : "bg-border text-text-muted cursor-not-allowed"
        }`}
      >
        {saving ? "جارٍ الحفظ..." : "حفظ الملاحظة"}
      </button>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function NotesPage() {
  const { notes, loadNotes, addNote, removeNote } = useNotesStore();

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  return (
    <AppShell>
      <div className="p-4 space-y-5 max-w-lg mx-auto">
        {/* Page header */}
        <div className="pt-1">
          <h1 className="text-xl font-bold">الملاحظات</h1>
          {notes.length > 0 && (
            <p className="text-sm text-text-muted mt-0.5">
              {notes.length} {notes.length === 1 ? "ملاحظة" : "ملاحظات"}
            </p>
          )}
        </div>

        {/* Add form */}
        <AddNoteForm onAdd={addNote} />

        {/* Notes list */}
        {notes.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="space-y-3 pb-4">
            {notes.map((note) => (
              <NoteCard key={note.id} note={note} onDelete={removeNote} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
