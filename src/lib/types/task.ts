import type { MaybeUnreadable } from "@/lib/crypto/unreadable";
import type { RecurrenceRule } from "@/lib/utils/recurrence";

// Child task subset for parent card step progress.
export interface SubtaskSummary {
  id: string;
  is_completed: boolean;
}

export type TaskSyncState =
  "pending_create" | "pending_update" | "readonly_recurring";

export type DayPart = "morning" | "afternoon" | "evening";

export interface Task extends MaybeUnreadable {
  id: string;
  user_id: string;
  project_id: string | null;
  parent_id: string | null;
  content: string | null;
  description: string | null;
  priority: 1 | 2 | 3 | 4;
  due_date: string | null;
  do_date: string | null;
  postpone_count?: number;
  original_do_date?: string | null;
  is_evening: boolean;
  day_part?: DayPart | null;
  is_completed: boolean;
  completed_at: string | null;
  day_order: number;
  recurrence: RecurrenceRule | null;
  recurring_series_id: string | null;
  reminder_days?: number;
  google_event_id: string | null;
  google_etag: string | null;
  remote_calendar_id?: string | null;
  remote_id?: string | null;
  etag?: string | null;
  ics_uid?: string | null;
  sync_state?: TaskSyncState | null;
  version?: number;
  created_at: string;
  updated_at: string;
  subtasks?: SubtaskSummary[];
}

export interface Project extends MaybeUnreadable {
  id: string;
  user_id: string;
  name: string | null;
  color: string;
  view_style: "list" | "board";
  is_inbox: boolean;
  is_archived: boolean;
  version?: number;
  created_at: string;
  updated_at: string;
}

export interface CreateTaskInput {
  content: string;
  description?: string;
  priority?: 1 | 2 | 3 | 4;
  due_date?: string;
  do_date?: string;
  postpone_count?: number;
  original_do_date?: string | null;
  is_evening?: boolean;
  day_part?: DayPart | null;
  project_id?: string;
  parent_id?: string;
  recurrence?: RecurrenceRule | null;
  reminder_days?: number;
  is_completed?: boolean;
  completed_at?: string | null;
  day_order?: number;
  created_at?: string;
}

export interface UpdateTaskInput {
  id: string;
  content?: string;
  description?: string | null;
  priority?: 1 | 2 | 3 | 4;
  due_date?: string | null;
  do_date?: string | null;
  postpone_count?: number;
  original_do_date?: string | null;
  is_evening?: boolean;
  day_part?: DayPart | null;
  is_completed?: boolean;
  completed_at?: string | null;
  day_order?: number;
  project_id?: string | null;
  recurrence?: RecurrenceRule | null;
  recurring_series_id?: string | null;
  reminder_days?: number;
  remote_calendar_id?: string | null;
  remote_id?: string | null;
  etag?: string | null;
  ics_uid?: string | null;
  sync_state?: TaskSyncState | null;
  expectedVersion?: number;
}

export interface CalDavPendingDelete {
  id: string;
  user_id: string;
  remote_calendar_id: string;
  remote_id: string;
  etag: string | null;
  created_at: string;
}
