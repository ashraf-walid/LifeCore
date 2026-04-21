// features/notes/store/notes.store.ts

import { create } from 'zustand';
import { Note } from '../types';
import * as repo from '../db/notes.repo';

type NotesState = {
  notes: Note[];

  loadNotes: () => Promise<void>;
  addNote: (title: string, content: string) => Promise<void>;
  removeNote: (id: string) => Promise<void>;
};

export const useNotesStore = create<NotesState>((set) => ({
  notes: [],

  loadNotes: async () => {
    const notes = await repo.getAllNotes();
    set({ notes });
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

  removeNote: async (id) => {
    await repo.deleteNote(id);

    set((state) => ({
      notes: state.notes.filter((n) => n.id !== id),
    }));
  },
}));