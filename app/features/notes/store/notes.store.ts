// features/notes/store/notes.store.ts

import { create } from 'zustand';
import { Note } from '../types';
import * as repo from '../db/notes.repo';

type NotesState = {
  notes: Note[];
  loading: boolean;

  loadNotes: () => Promise<void>;
  addNote: (title: string, content: string) => Promise<void>;
  updateNote: (note: Note) => Promise<void>;
  removeNote: (id: string) => Promise<void>;
};

export const useNotesStore = create<NotesState>((set) => ({
  notes: [],
  loading: true, // Start as true

  loadNotes: async () => {
    set({ loading: true });
    try {
      const notes = await repo.getAllNotes();
      set({ notes, loading: false });
    } catch (error) {
      console.error("Failed to load notes:", error);
      set({ loading: false });
    }
  },

  addNote: async (title, content) => {
    const now = Date.now();

    const note: Note = {
      id: crypto.randomUUID(),
      title,
      content,
      searchText: `${title} ${content}`,
      createdAt: now,
      updatedAt: now,
    };

    await repo.createNote(note);

    set((state) => ({
      notes: [note, ...state.notes],
    }));
  },

  updateNote: async (note) => {
    const updatedNote = {
      ...note,
      searchText: `${note.title} ${note.content}`,
      updatedAt: Date.now(),
    };
    await repo.updateNote(updatedNote);
    set((state) => ({
      notes: state.notes.map((n) => (n.id === note.id ? updatedNote : n)),
    }));
  },

  removeNote: async (id) => {
    await repo.deleteNote(id);

    set((state) => ({
      notes: state.notes.filter((n) => n.id !== id),
    }));
  },
}));