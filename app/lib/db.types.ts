// lib/db.types.ts

import { DBSchema } from "idb";
import { Note } from "@/features/notes/types";
import { Person } from "@/features/people/types";
import { Link } from "@/features/links/types";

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
}
