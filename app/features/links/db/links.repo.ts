// features/links/db/links.repo.ts

import { dbPromise } from "@/lib/db";
import { Link, LinkCategory } from "../types";

const STORE = "links";

export async function createLink(
  url: string,
  title: string,
  category: LinkCategory,
  description?: string,
  tags: string[] = [],
): Promise<Link> {
  const db = await dbPromise;

  const link: Link = {
    id: crypto.randomUUID(),
    url,
    title,
    category,
    description,
    tags,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  if (!db) return link;
  await db.put(STORE, link);
  return link;
}

export async function getAllLinks(): Promise<Link[]> {
  const db = await dbPromise;
  if (!db) return [];
  const links = await db.getAllFromIndex(STORE, "createdAt");
  return links.reverse();
}

export async function deleteLink(id: string): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.delete(STORE, id);
}

export async function updateLink(link: Link): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.put(STORE, { ...link, updatedAt: Date.now() });
}
