// features/links/types.ts

export type LinkCategory =
  | "video"
  | "social"
  | "tool"
  | "reference"
  | "project"
  | "general"
  | "other";

export interface Link {
  id: string;

  url: string;
  title: string;
  description?: string;
  category: LinkCategory;

  favicon?: string; // stored as data URL or absolute URL

  tags: string[];

  createdAt: number;
  updatedAt: number;
  /** Last time the user actually opened this link (IndexedDB, local only). */
  lastOpenedAt?: number;
}
