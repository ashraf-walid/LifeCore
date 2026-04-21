// features/notes/db/notes.repo.ts

import { dbPromise } from '@/lib/db';
import { Note } from '../types';

const STORE = 'notes';

export async function createNote(note: Note) {
  const db = await dbPromise;
  await db.put(STORE, note);
}

export async function getAllNotes(): Promise<Note[]> {
  const db = await dbPromise;
  return db.getAll(STORE);
}

export async function deleteNote(id: string) {
  const db = await dbPromise;
  await db.delete(STORE, id);
}