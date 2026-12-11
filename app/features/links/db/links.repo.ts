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

/** Records that the user opened this link now (drives the days-since chip). */
export async function markLinkOpened(id: string): Promise<number> {
  const now = Date.now();
  const db = await dbPromise;
  if (!db) return now;
  const link = await db.get(STORE, id);
  if (link) await db.put(STORE, { ...link, lastOpenedAt: now });
  return now;
}

// ── Links-page visit tracking (settings store, IndexedDB) ──────
// The home tile shows a badge when the links page has not been opened
// for 20 hours; opening the page resets the clock.
const PAGE_OPENED_KEY = "links_page_last_opened_at";
export const LINKS_PAGE_BADGE_AFTER_MS = 20 * 60 * 60 * 1000;

export async function getLinksPageLastOpenedAt(): Promise<number | null> {
  const db = await dbPromise;
  if (!db) return null;
  const row = await db.get("settings", PAGE_OPENED_KEY);
  return typeof row?.value === "number" ? row.value : null;
}

export async function markLinksPageOpened(): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.put("settings", { key: PAGE_OPENED_KEY, value: Date.now() });
}
