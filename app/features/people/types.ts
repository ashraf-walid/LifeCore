// features/people/types.ts

export type PersonRelation = 'family' | 'friend' | 'coworker' | 'other';

export interface Person {
  id: string;
  name: string;
  relation: PersonRelation;
  phone?: string;
  birthDate?: string;
  notes?: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}
