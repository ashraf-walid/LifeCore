// features/links/store/links.store.ts

import { create } from "zustand";
import { Link, LinkCategory } from "../types";
import * as repo from "../db/links.repo";

interface LinksState {
  links: Link[];
  loadLinks: () => Promise<void>;
  addLink: (
    url: string,
    title: string,
    category: LinkCategory,
    description?: string,
  ) => Promise<void>;
  removeLink: (id: string) => Promise<void>;
  markOpened: (id: string) => Promise<void>;
}

export const useLinksStore = create<LinksState>((set) => ({
  links: [],

  loadLinks: async () => {
    const links = await repo.getAllLinks();
    set({ links });
  },

  addLink: async (url, title, category, description) => {
    const link = await repo.createLink(url, title, category, description);
    set((state) => ({
      links: [link, ...state.links],
    }));
  },

  removeLink: async (id) => {
    await repo.deleteLink(id);
    set((state) => ({
      links: state.links.filter((l) => l.id !== id),
    }));
  },

  markOpened: async (id) => {
    const now = await repo.markLinkOpened(id);
    set((state) => ({
      links: state.links.map((l) => (l.id === id ? { ...l, lastOpenedAt: now } : l)),
    }));
  },
}));
