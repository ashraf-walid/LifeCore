// features/missions/store/missions.store.ts

import { create } from "zustand";
import { Mission, MissionPriority } from "../types";
import * as repo from "../db/missions.repo";

interface MissionsState {
  missions: Mission[];
  loading: boolean;
  loadMissions: () => Promise<void>;
  addMission: (
    title: string,
    priority: MissionPriority,
    description?: string,
    dueDate?: number,
  ) => Promise<void>;
  toggleMission: (id: string) => Promise<void>;
  removeMission: (id: string) => Promise<void>;
}

export const useMissionsStore = create<MissionsState>((set, get) => ({
  missions: [],
  loading: true,

  loadMissions: async () => {
    set({ loading: true });
    try {
      const missions = await repo.getAllMissions();
      set({ missions, loading: false });
    } catch (error) {
      console.error("Failed to load missions:", error);
      set({ loading: false });
    }
  },

  addMission: async (title, priority, description, dueDate) => {
    const mission = await repo.createMission(
      title,
      priority,
      description,
      dueDate,
    );
    set((state) => ({ missions: [mission, ...state.missions] }));
  },

  toggleMission: async (id) => {
    const mission = get().missions.find((m) => m.id === id);
    if (!mission) return;

    const updated: Mission = {
      ...mission,
      completedAt: mission.completedAt ? undefined : Date.now(),
      updatedAt: Date.now(),
    };

    await repo.updateMission(updated);
    set((state) => ({
      missions: state.missions.map((m) => (m.id === id ? updated : m)),
    }));
  },

  removeMission: async (id) => {
    await repo.deleteMission(id);
    set((state) => ({
      missions: state.missions.filter((m) => m.id !== id),
    }));
  },
}));
