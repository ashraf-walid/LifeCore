// features/missions/db/missions.repo.ts

import { dbPromise } from "@/lib/db";
import { Mission, MissionPriority } from "../types";

const STORE = "missions";

export async function createMission(
  title: string,
  priority: MissionPriority,
  description?: string,
  dueDate?: number,
  tags: string[] = [],
): Promise<Mission> {
  const db = await dbPromise;
  const mission: Mission = {
    id: crypto.randomUUID(),
    title,
    description,
    dueDate,
    completedAt: undefined,
    priority,
    tags,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  if (!db) return mission;
  await db.put(STORE, mission);
  return mission;
}

export async function getAllMissions(): Promise<Mission[]> {
  const db = await dbPromise;
  if (!db) return [];
  const missions = await db.getAllFromIndex(STORE, "createdAt");
  return missions.reverse();
}

export async function updateMission(mission: Mission): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.put(STORE, { ...mission, updatedAt: Date.now() });
}

export async function deleteMission(id: string): Promise<void> {
  const db = await dbPromise;
  if (!db) return;
  await db.delete(STORE, id);
}
