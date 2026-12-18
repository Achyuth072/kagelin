import type { MaybeUnreadable } from "@/lib/crypto/unreadable";
import type { Task, Project } from "@/lib/types/task";
import type { Habit, HabitEntry } from "@/lib/types/habit";
import type { FocusLog } from "@/lib/types/focus";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { Profile, UserSettings } from "@/lib/types/profile";
import { resolveTaskDayPart } from "@/lib/utils/day-part";
import { shouldDefaultAllowFocusTimer } from "@/lib/utils/habit-focus";

export interface Label extends MaybeUnreadable {
  id: string;
  user_id: string;
  name: string | null;
  color: string;
  created_at: string;
}

export interface TaskLabel {
  task_id: string;
  label_id: string;
  created_at: string;
}

export interface BackupProfile {
  id: string;
  display_name: string | null;
  settings: UserSettings;
  timezone: string;
}

// Allowlist portable fields so privileged columns are never exported or restored.
export function pickBackupProfile(
  row: Partial<Profile> & { id: string },
): BackupProfile {
  return {
    id: row.id,
    display_name: row.display_name ?? null,
    settings: row.settings ?? {},
    timezone: row.timezone ?? "UTC",
  };
}

/**
 * Strips CalDAV remote sync columns from restored `tasks` and `calendar_events`
 * rows so a WebDAV Restore does not re-attach stale ETags or remote IDs (ADR 0028).
 */
export function stripCalDavSyncState<T extends Record<string, unknown>>(
  row: T,
): T {
  const copy = { ...row } as Record<string, unknown>;
  delete copy.remote_calendar_id;
  delete copy.remote_id;
  delete copy.etag;
  delete copy.sync_state;
  return copy as T;
}

export function normalizeBackupTask(task: Task): Task {
  const dayPart = resolveTaskDayPart(task);
  return {
    ...task,
    postpone_count: task.postpone_count ?? 0,
    original_do_date: task.original_do_date ?? null,
    day_part: dayPart,
    is_evening: dayPart === "evening",
  };
}

export function normalizeBackupHabit(habit: Habit): Habit {
  return {
    ...habit,
    show_on_calendar: Boolean(habit.show_on_calendar ?? false),
    allow_focus_timer:
      habit.allow_focus_timer !== undefined
        ? Boolean(habit.allow_focus_timer)
        : shouldDefaultAllowFocusTimer(habit),
    default_duration_minutes: habit.default_duration_minutes ?? null,
  };
}

export function normalizeBackupFocusLog(log: FocusLog): FocusLog {
  return {
    ...log,
    task_id: log.task_id ?? null,
    habit_id: log.habit_id ?? null,
  };
}

export interface BackupMetadata {
  version: 1 | 2;
  appVersion: string;
  exportedAt: string;
}

export interface BackupData {
  metadata: BackupMetadata;
  tasks: Task[];
  projects: Project[];
  habits: Habit[];
  habit_entries: HabitEntry[];
  focus_logs: FocusLog[];
  events: CalendarEvent[];
  labels?: Label[];
  task_labels?: TaskLabel[];
  profiles?: BackupProfile[];
  location_history?: string[];
}
