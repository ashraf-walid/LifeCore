// lib/db.types.ts

import { DBSchema } from "idb";
import { Note } from "@/features/notes/types";
import { Person, PersonEvent } from "@/features/people/types";
import { Link } from "@/features/links/types";
import { Mission } from "@/features/missions/types";
import { AttendanceDay } from "@/features/attendance/types";

export interface LifeCoreDB extends DBSchema {
  notes: {
    key: string;
    value: Note;
    indexes: {
      createdAt: number;
      updatedAt: number;
    };
  };
  people: {
    key: string;
    value: Person;
    indexes: {
      createdAt: number;
      updatedAt: number;
      relation: string;
    };
  };
  links: {
    key: string;
    value: Link;
    indexes: {
      createdAt: number;
      updatedAt: number;
      category: string;
    };
  };
  missions: {
    key: string;
    value: Mission;
    indexes: {
      createdAt: number;
      updatedAt: number;
      priority: string;
      dueDate: number;
      completedAt: number;
    };
  };
  settings: {
    key: string;
    value: { key: string; value: any };
  };
  attendance: {
    key: string;
    value: AttendanceDay;
  };
  person_events: {
    key: string;
    value: PersonEvent;
    indexes: {
      personId: string;
      date: string;
      createdAt: number;
    };
  };
}
