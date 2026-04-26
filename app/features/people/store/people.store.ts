// features/people/store/people.store.ts

import { create } from 'zustand';
import { Person, PersonRelation } from '../types';
import { createPerson, getAllPeople, deletePerson } from '../db/people.repo';

interface PeopleState {
  people: Person[];
  loading: boolean;
  loadPeople: () => Promise<void>;
  addPerson: (name: string, relation: PersonRelation, phone?: string, birthDate?: string, notes?: string) => Promise<void>;
  updatePerson: (person: Person) => Promise<void>;
  removePerson: (id: string) => Promise<void>;
  getPerson: (id: string) => Promise<Person | undefined>;
}

export const usePeopleStore = create<PeopleState>((set, get) => ({
  people: [],
  loading: false,
  loadPeople: async () => {
    set({ loading: true });
    try {
      const people = await getAllPeople();
      set({ people, loading: false });
    } catch (error) {
      set({ loading: false });
      console.error('Failed to load people:', error);
    }
  },
  addPerson: async (name, relation, phone, birthDate, notes) => {
    const newPerson = await createPerson(name, relation, phone, birthDate, notes);
    set((state) => ({
      people: [newPerson, ...state.people],
    }));
  },
  updatePerson: async (person) => {
    const { updatePerson: updateInRepo } = await import('../db/people.repo');
    await updateInRepo(person);
    set((state) => ({
      people: state.people.map((p) => (p.id === person.id ? { ...person, updatedAt: Date.now() } : p)),
    }));
  },
  removePerson: async (id) => {
    await deletePerson(id);
    set((state) => ({
      people: state.people.filter((p) => p.id !== id),
    }));
  },
  getPerson: async (id) => {
    // Try memory first
    const found = get().people.find(p => p.id === id);
    if (found) return found;

    // Fallback to repo
    const { getPerson: getFromRepo } = await import('../db/people.repo');
    return getFromRepo(id);
  },
}));
