import type { MobileSwipeLeftAction } from "@/lib/store/uiStore";

export interface SwipeLeftActionConfig {
  id: MobileSwipeLeftAction;
  label: string;
  description: string;
  ariaDescription: string;
  bgClass: string;
  fgClass: string;
  icon: "trash" | "moon" | "sun" | "play";
}

export const SWIPE_LEFT_ACTION_CONFIG: Record<
  MobileSwipeLeftAction,
  SwipeLeftActionConfig
> = {
  delete: {
    id: "delete",
    label: "Delete",
    description: "Remove the task",
    ariaDescription: "Swipe right to complete, swipe left to delete",
    bgClass: "bg-destructive",
    fgClass: "text-destructive-foreground",
    icon: "trash",
  },
  defer_evening: {
    id: "defer_evening",
    label: "Evening",
    description: "Move to this evening",
    ariaDescription: "Swipe right to complete, swipe left to move to evening",
    bgClass: "bg-swipe-defer-evening",
    fgClass: "text-swipe-defer-evening-foreground",
    icon: "moon",
  },
  defer_tomorrow: {
    id: "defer_tomorrow",
    label: "Tomorrow",
    description: "Defer to tomorrow",
    ariaDescription: "Swipe right to complete, swipe left to defer to tomorrow",
    bgClass: "bg-swipe-defer-tomorrow",
    fgClass: "text-swipe-defer-tomorrow-foreground",
    icon: "sun",
  },
  focus: {
    id: "focus",
    label: "Focus",
    description: "Start a focus session",
    ariaDescription:
      "Swipe right to complete, swipe left to start a focus session",
    bgClass: "bg-brand",
    fgClass: "text-brand-foreground",
    icon: "play",
  },
};

export const SWIPE_LEFT_ACTION_OPTIONS: SwipeLeftActionConfig[] = [
  SWIPE_LEFT_ACTION_CONFIG.delete,
  SWIPE_LEFT_ACTION_CONFIG.defer_evening,
  SWIPE_LEFT_ACTION_CONFIG.defer_tomorrow,
  SWIPE_LEFT_ACTION_CONFIG.focus,
];
