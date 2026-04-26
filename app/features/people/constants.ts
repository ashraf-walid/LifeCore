// features/people/constants.ts
import { PersonRelation } from "./types";

export const RELATIONS_MAP: Record<PersonRelation, { label: string; icon: string }> = {
  family: { label: "عائلة", icon: "🏠" },
  friend: { label: "صديق", icon: "🤝" },
  coworker: { label: "زميل عمل", icon: "💼" },
  other: { label: "آخر", icon: "👤" },
};
