// features/people/db/people.repo.ts

import { dbPromise } from "@/lib/db";
import { Person, PersonRelation } from "../types";

export const createPerson = async (
  name: string,
  relation: PersonRelation,
  phone?: string,
  notes?: string,
  tags: string[] = []
): Promise<Person> => {
  const db = await dbPromise;
  const person: Person = {
    id: crypto.randomUUID(),
    name,
    relation,
    phone,
    notes,
    tags,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  await db.add('people', person);
  return person;
};

export const getAllPeople = async (): Promise<Person[]> => {
  const db = await dbPromise;
  return db.getAllFromIndex('people', 'createdAt');
};

export const deletePerson = async (id: string): Promise<void> => {
  const db = await dbPromise;
  await db.delete('people', id);
};

export const updatePerson = async (person: Person): Promise<void> => {
  const db = await dbPromise;
  const updatedPerson = {
    ...person,
    updatedAt: Date.now(),
  };
  await db.put('people', updatedPerson);
};
