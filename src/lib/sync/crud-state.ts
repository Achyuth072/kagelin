import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { TaskSyncState } from "@/lib/types/task";

export type SyncState = CalendarEvent["sync_state"];
export type CrudAction = "edit" | "delete";

export interface CrudTransition {
  newState: SyncState;
  hardDelete: boolean;
}

export interface TaskCrudTransition {
  newState: TaskSyncState | null;
  hardDelete: boolean;
  enqueueTombstone: boolean;
}

export function applyCrudTransition(
  current: SyncState,
  action: CrudAction,
): CrudTransition {
  if (action === "edit") {
    // Never downgrade pending_create — no remote exists yet
    if (current === "pending_create")
      return { newState: "pending_create", hardDelete: false };
    return { newState: "pending_update", hardDelete: false };
  }

  // action === "delete"
  if (current === "pending_create") {
    // Nothing remote exists — skip the remote call, hard-delete now
    return { newState: null, hardDelete: true };
  }
  return { newState: "pending_delete", hardDelete: false };
}

export function applyTaskCrudTransition(
  current: TaskSyncState | null | undefined,
  action: CrudAction,
): TaskCrudTransition {
  if (action === "edit") {
    if (current === "readonly_recurring") {
      return {
        newState: "readonly_recurring",
        hardDelete: false,
        enqueueTombstone: false,
      };
    }
    if (current === "pending_create") {
      return {
        newState: "pending_create",
        hardDelete: false,
        enqueueTombstone: false,
      };
    }
    return {
      newState: "pending_update",
      hardDelete: false,
      enqueueTombstone: false,
    };
  }

  // Tasks always hard-delete locally and enqueue an outbound tombstone if a remote item exists.
  return {
    newState: null,
    hardDelete: true,
    enqueueTombstone: current !== "pending_create",
  };
}
