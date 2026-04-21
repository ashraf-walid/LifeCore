// features/notes/db/notes.repo.ts

import { dbPromise } from '@/lib/db';
import { Note } from '../types';

const STORE = 'notes';

export async function createNote(note: Note) {
  const db = await dbPromise;
  if (!db) return;
  await db.put(STORE, note);
}

export async function getAllNotes(): Promise<Note[]> {
  const db = await dbPromise;
  if (!db) return [];
  return db.getAll(STORE);
}

export async function deleteNote(id: string) {
  const db = await dbPromise;
  if (!db) return;
  await db.delete(STORE, id);
}