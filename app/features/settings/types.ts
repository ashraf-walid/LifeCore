// features/settings/types.ts

export interface CategoryInfo {
  label: string;
  icon: string;
}

export interface AppSettings {
  birthdayReminderDays: number;
  eventReminderDays: number;
  relationsMap: Record<string, CategoryInfo>;
  linkCategoriesMap: Record<string, CategoryInfo>;
}

export const DEFAULT_RELATIONS: Record<string, CategoryInfo> = {
  family:   { label: "عائلة",   icon: "🏠" },
  friend:   { label: "صديق",   icon: "🤝" },
  coworker: { label: "زميل عمل", icon: "💼" },
  other:    { label: "آخر",     icon: "👤" },
};

export const DEFAULT_LINK_CATEGORIES: Record<string, CategoryInfo> = {
  video:     { label: "يوتيوب",   icon: "🎬" }, 
  social:    { label: "فيسبوك", icon: "🌐" }, 
  tool:      { label: "أداة تقنية",   icon: "🔧" }, 
  reference: { label: "مرجع",   icon: "📚" }, 
  project:   { label: "مشروعي",      icon: "🚀" }, 
  general:   { label: "موقع عام",     icon: "🔗" },
  other:     { label: "أخرى",        icon: "✨" },
};

export const DEFAULT_SETTINGS: AppSettings = {
  birthdayReminderDays: 30,
  eventReminderDays: 30,
  relationsMap: DEFAULT_RELATIONS,
  linkCategoriesMap: DEFAULT_LINK_CATEGORIES,
};
