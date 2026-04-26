// features/people/store/people-events.store.ts

import { create } from "zustand";
import { PersonEvent } from "../types";
import {
  createPersonEvent,
  getPersonEvents,
  deletePersonEvent,
  getUpcomingPersonEvents,
  updatePersonEvent,
} from "../db/people-events.repo";

interface PeopleEventsState {
  events: PersonEvent[];
  upcomingEvents: PersonEvent[];
  loadEvents: (personId: string) => Promise<void>;
  loadUpcomingEvents: (daysAhead?: number) => Promise<void>;
  addEvent: (
    personId: string,
    title: string,
    date: string,
    description?: string,
    icon?: string,
  ) => Promise<void>;
  updateEvent: (
    id: string,
    updates: Partial<Omit<PersonEvent, "id" | "personId" | "createdAt">>
  ) => Promise<void>;
  removeEvent: (id: string) => Promise<void>;
}

export const usePeopleEventsStore = create<PeopleEventsState>((set) => ({
  events: [],
  upcomingEvents: [],

  loadEvents: async (personId) => {
    const events = await getPersonEvents(personId);
    set({ events });
  },

  loadUpcomingEvents: async (daysAhead = 30) => {
    const upcomingEvents = await getUpcomingPersonEvents(daysAhead);
    set({ upcomingEvents });
  },

  addEvent: async (personId, title, date, description, icon) => {
    const event = await createPersonEvent(personId, title, date, description, icon);
    set((state) => ({
      events: [event, ...state.events].sort((a, b) =>
        b.date > a.date ? 1 : -1
      ),
    }));
  },

  removeEvent: async (id) => {
    await deletePersonEvent(id);
    set((state) => ({
      events: state.events.filter((e) => e.id !== id),
    }));
  },

  updateEvent: async (id, updates) => {
    const updated = await updatePersonEvent(id, updates);
    if (updated) {
      set((state) => ({
        events: state.events
          .map((e) => (e.id === id ? updated : e))
          .sort((a, b) => (b.date > a.date ? 1 : -1)),
      }));
    }
  },
}));
