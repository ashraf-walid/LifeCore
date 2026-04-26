// features/settings/store/settings.store.ts

import { create } from "zustand";
import { AppSettings, DEFAULT_SETTINGS, CategoryInfo } from "../types";
import { settingsRepo } from "../repo/settings.repo";

interface SettingsState {
  settings: AppSettings;
  loading: boolean;
  loadSettings: () => Promise<void>;
  updateSetting: (key: keyof AppSettings, value: any) => Promise<void>;
  updateCategoryLabel: (type: 'relationsMap' | 'linkCategoriesMap', key: string, label: string) => Promise<void>;
  updateCategoryIcon: (type: 'relationsMap' | 'linkCategoriesMap', key: string, icon: string) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loading: false,

  loadSettings: async () => {
    set({ loading: true });
    try {
      const settings = await settingsRepo.getSettings();
      set({ settings, loading: false });
    } catch (error) {
      console.error("Failed to load settings:", error);
      set({ loading: false });
    }
  },

  updateSetting: async (key, value) => {
    try {
      await settingsRepo.updateSetting(key, value);
      set((state) => ({
        settings: { ...state.settings, [key]: value },
      }));
    } catch (error) {
      console.error(`Failed to update setting ${key}:`, error);
    }
  },

  updateCategoryLabel: async (type, key, label) => {
    const current = get().settings[type];
    const updated = { ...current, [key]: { ...current[key], label } };
    await get().updateSetting(type, updated);
  },

  updateCategoryIcon: async (type, key, icon) => {
    const current = get().settings[type];
    const updated = { ...current, [key]: { ...current[key], icon } };
    await get().updateSetting(type, updated);
  },
}));
