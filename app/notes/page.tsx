// app/notes/page.tsx

'use client';

import { useEffect, useState } from 'react';
import { useNotesStore } from '@/features/notes/store/notes.store';

export default function NotesPage() {
  const { notes, loadNotes, addNote, removeNote } = useNotesStore();

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  useEffect(() => {
    loadNotes();
  }, []);

  const handleAdd = async () => {
    if (!title.trim()) return;

    await addNote(title, content);

    setTitle('');
    setContent('');
  };

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-bold">Notes</h1>

      <div className="space-y-2">
        <input
          className="border p-2 w-full"
          placeholder="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <textarea
          className="border p-2 w-full"
          placeholder="Content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />

        <button
          onClick={handleAdd}
          className="bg-blue-500 text-white p-2 w-full"
        >
          Add Note
        </button>
      </div>

      <div className="space-y-2">
        {notes.map((note) => (
          <div key={note.id} className="border p-2">
            <h2 className="font-semibold">{note.title}</h2>
            <p>{note.content}</p>

            <button
              onClick={() => removeNote(note.id)}
              className="text-red-500 mt-2"
            >
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}