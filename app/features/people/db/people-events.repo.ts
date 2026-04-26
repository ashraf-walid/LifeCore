// features/people/db/people-events.repo.ts

import { dbPromise } from "@/lib/db";
import { PersonEvent } from "../types";

const STORE = "person_events";

export async function createPersonEvent(
  personId: string,
  title: string,
  date: string,
  description?: string,
  icon?: string,
): Promise<PersonEvent> {
  const db = await dbPromise;
  const event: PersonEvent = {
    id: crypto.randomUUID(),
    personId,
    title,
    date,
    description,
    icon: icon || "📋",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  if (!db) return event;
  await db.put(STORE, event);
  return event;
}

export async function updatePersonEvent(
  id: string,
  updates: Partial<Omit<PersonEvent, "id" | "personId" | "createdAt">>
): Promise<PersonEvent | null> {
  const db = await dbPromise;
  if (!db) return null;
  const existing = await db.get(STORE, id);
  if (!existing) return null;

  const updated: PersonEvent = {
    ...existing,
    ...updates,
    updatedAt: Date.now(),
  };

  await db.put(STORE, updated);
  return updated;
}

export async function getPersonEvents(personId: string): Promise<PersonEvent[]> {
  const db = await dbPromise;
  if (!db) return [];
  const all = await db.getAllFromIndex(STORE, "personId", personId);
  // Sort by date descending (newest first), future events at top
  return all.sort((a, b) => (b.date > a.date ? 1 : -1));
}

export async function deletePersonEvent(id: string): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.delete(STORE, id);
}

export async function getUpcomingPersonEvents(daysAhead = 30): Promise<PersonEvent[]> {
  const db = await dbPromise;
  if (!db) return [];

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const limit = new Date();
  limit.setDate(limit.getDate() + daysAhead);

  const todayStr = today.toISOString().split("T")[0];
  const limitStr = limit.toISOString().split("T")[0];

  const all = await db.getAll(STORE);
  return all
    .filter((e) => e.date >= todayStr && e.date <= limitStr)
    .sort((a, b) => (a.date > b.date ? 1 : -1));
}
