// features/missions/types.ts

export type MissionPriority = 'low' | 'medium' | 'high';

export type MissionStatus = 'pending' | 'completed';

export interface Mission {
  id: string;
  title: string;
  description?: string;
  dueDate?: number;       // timestamp — optional deadline
  completedAt?: number;   // undefined = pending, number = done timestamp
  priority: MissionPriority;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}
