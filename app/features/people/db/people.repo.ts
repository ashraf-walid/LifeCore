// features/people/db/people.repo.ts

import { dbPromise } from "@/lib/db";
import { Person, PersonRelation } from "../types";

const STORE = "people";

export async function createPerson(
  name: string,
  relation: PersonRelation,
  phone?: string,
  birthDate?: string,
  notes?: string,
  tags: string[] = [],
): Promise<Person> {
  const db = await dbPromise;
  const person: Person = {
    id: crypto.randomUUID(),
    name,
    relation,
    phone,
    birthDate,
    notes,
    tags,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  if (!db) return person;
  await db.put(STORE, person);
  return person;
}

export async function getAllPeople(): Promise<Person[]> {
  const db = await dbPromise;
  if (!db) return [];
  const people = await db.getAllFromIndex(STORE, "createdAt");
  return people.reverse();
}

export async function deletePerson(id: string): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.delete(STORE, id);
}

export async function updatePerson(person: Person): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.put(STORE, { ...person, updatedAt: Date.now() });
}

export async function getPerson(id: string): Promise<Person | undefined> {
  const db = await dbPromise;
  if (!db) return undefined;
  return db.get(STORE, id);
}
