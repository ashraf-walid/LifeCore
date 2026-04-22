// features/links/types.ts

export type LinkCategory =
  | "article"
  | "video"
  | "tool"
  | "reference"
  | "social"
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
}
