// app/notes/page.tsx

"use client";

import { useEffect, useState, useRef } from "react";
import { useNotesStore } from "@/features/notes/store/notes.store";
import AppShell from "@/components/layout/AppShell";
import { Note } from "@/features/notes/types";
import SearchBar from "@/components/ui/SearchBar";
import { useDictation } from "@/features/notes/useDictation";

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

/** Mic toggle + live interim words; appends final phrases via onText. */
function DictationBar({ onText }: { onText: (text: string) => void }) {
  const { supported, listening, interim, error, toggle } = useDictation(onText);
  if (!supported) return null;
  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-label={listening ? "إيقاف الإملاء الصوتي" : "بدء الإملاء الصوتي"}
        className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-black transition-all active:scale-95 ${
          listening
            ? "bg-rose-500 text-white"
            : "bg-primary/10 text-primary"
        }`}
      >
        <span className={listening ? "animate-pulse" : ""}>🎙️</span>
        {listening ? "بيسمعك… دوس للإيقاف" : "إملاء صوتي"}
      </button>
      {listening && interim && (
        <p className="mt-1.5 text-xs text-text-muted leading-relaxed">{interim}…</p>
      )}
      {error && <p className="mt-1.5 text-xs font-bold text-rose-500">{error}</p>}
    </div>
  );
}

const appendDictated = (prev: string, text: string) =>
  prev.trim() ? `${prev.trimEnd()} ${text}` : text;

// ─────────────────────────────────────────────────────────────────────────────

interface NoteCardProps {
  note: Note;
  onUpdate: (note: Note) => Promise<void>;
  onDelete: (id: string) => void;
}

function NoteCard({ note, onUpdate, onDelete }: NoteCardProps) {
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const textToCopy = `${note.title}\n${note.content}`;
    navigator.clipboard.writeText(textToCopy).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleDeletePress = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirming) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onDelete(note.id);
    } else {
      setConfirming(true);
      confirmTimer.current = setTimeout(() => setConfirming(false), 3000);
    }
  };

  const handleEditPress = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditing(true);
  };

  const handleUpdate = async () => {
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onUpdate({ ...note, title: title.trim(), content: content.trim() });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    return () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    };
  }, []);

  if (editing) {
    return (
      <div className="bg-surface border-2 border-primary rounded-2xl p-4 space-y-3 ring-4 ring-primary/5">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="العنوان"
          className="w-full bg-transparent text-base font-semibold outline-none"
          autoFocus
        />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="اكتب ملاحظتك هنا..."
          rows={3}
          className="w-full bg-transparent text-sm text-text-muted outline-none resize-none leading-relaxed"
        />
        <DictationBar
          onText={(text) => setContent((prev) => appendDictated(prev, text))}
        />
        <div className="flex gap-2 pt-2">
          <button
            onClick={handleUpdate}
            disabled={!title.trim() || saving}
            className="flex-1 bg-primary text-white py-2 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-50"
          >
            {saving ? "جاري الحفظ..." : "حفظ التعديل"}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setEditing(false);
              setTitle(note.title);
              setContent(note.content);
            }}
            className="px-4 bg-border text-text-muted py-2 rounded-xl text-sm font-semibold"
          >
            إلغاء
          </button>
        </div>
      </div>
    );
  }

  return (
    <div 
      onClick={() => setExpanded(!expanded)}
      className="bg-surface border border-border rounded-2xl p-4 transition-all group relative cursor-pointer active:scale-[0.99]"
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <h2 className="font-bold text-base leading-snug flex-1">
          {note.title}
        </h2>

        <div className="flex items-center gap-1">
          <button
            onClick={handleCopy}
            className={`text-xs px-2 py-1 rounded-lg font-bold transition-all duration-300 ${
              copied
                ? "bg-green-500/20 text-green-500 scale-105"
                : "text-text-muted hover:text-primary hover:bg-primary/10"
            }`}
          >
            {copied ? "تم النسخ!" : "نسخ"}
          </button>
          <button
            onClick={handleEditPress}
            className="text-xs px-2 py-1 rounded-lg font-medium text-text-muted hover:text-primary hover:bg-primary/10 transition-colors"
          >
            تعديل
          </button>
          <button
            onClick={handleDeletePress}
            aria-label={confirming ? "تأكيد الحذف" : "حذف الملاحظة"}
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

      {note.content ? (
        <p className={`text-text-muted text-sm leading-relaxed whitespace-pre-wrap ${!expanded ? "line-clamp-4" : ""}`}>
          {note.content}
        </p>
      ) : null}

      <div className="flex items-center justify-between mt-3">
        <div className="flex items-center gap-2">
          <p className="text-[10px] text-text-muted/40 uppercase tracking-tighter">
            {formatDate(note.createdAt)}
          </p>
          {note.content && note.content.split('\n').length > 4 && !expanded && (
            <span className="text-[10px] text-primary font-bold">عرض المزيد</span>
          )}
        </div>
        {note.updatedAt > note.createdAt && (
          <p className="text-[10px] text-primary/40 font-medium">عدّلت {formatDate(note.updatedAt)}</p>
        )}
      </div>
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

  const canSave = title.trim().length > 0 || content.trim().length > 0;

  const handleSave = async () => {
    if (!canSave || saving) return;
    // Voice notes may have no typed title: derive one from the first words.
    const finalTitle =
      title.trim() || content.trim().split(/\s+/).slice(0, 6).join(" ");
    setSaving(true);
    try {
      await onAdd(finalTitle, content.trim());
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

      <DictationBar
        onText={(text) => setContent((prev) => appendDictated(prev, text))}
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
  const { notes, loading, loadNotes, addNote, updateNote, removeNote } =
    useNotesStore();
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  const filtered = notes.filter((n) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  });

  return (
    <AppShell>
      <div className="p-4 space-y-5 max-w-lg mx-auto">
        {/* Page header */}
        <div className="pt-1">
          <h1 className="text-xl font-bold">الملاحظات</h1>
          {!loading && notes.length > 0 && (
            <p className="text-sm text-text-muted mt-0.5">
              {notes.length} {notes.length === 1 ? "ملاحظة" : "ملاحظات"}
            </p>
          )}
        </div>

        {/* Add form */}
        <AddNoteForm onAdd={addNote} />

        {/* Search Bar */}
        {notes.length > 0 && (
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="بحث في العناوين أو المحتوى..."
          />
        )}

        {/* Notes list */}
        {loading ? (
          <div className="flex justify-center py-10 text-text-muted">
            <span className="text-sm animate-pulse">جارٍ تحميل البيانات...</span>
          </div>
        ) : notes.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="space-y-3 pb-4">
            {filtered.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                onUpdate={updateNote}
                onDelete={removeNote}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
