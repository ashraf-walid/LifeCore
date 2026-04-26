// features/settings/repo/settings.repo.ts

import { dbPromise } from "@/lib/db";
import { AppSettings, DEFAULT_SETTINGS } from "../types";

export const settingsRepo = {
  async getSettings(): Promise<AppSettings> {
    const db = await dbPromise;
    if (!db) return DEFAULT_SETTINGS;

    const all = await db.getAll("settings");
    const settings = { ...DEFAULT_SETTINGS };

    all.forEach((item) => {
      // @ts-ignore
      settings[item.key as keyof AppSettings] = item.value;
    });

    return settings;
  },

  async updateSetting(key: keyof AppSettings, value: any): Promise<void> {
    const db = await dbPromise;
    if (!db) return;

    await db.put("settings", { key, value });
  },
};
