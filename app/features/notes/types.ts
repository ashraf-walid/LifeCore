// features/notes/types.ts

export type Note = {
  id: string;

  title: string;
  content: string;

  searchText: string; // for future search

  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
};