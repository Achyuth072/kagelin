import { getDataAdapter } from "@/lib/data";
import type {
  CalendarEvent,
  CreateCalendarEventInput,
  UpdateCalendarEventInput,
} from "@/lib/types/calendar-event";
import { applyCrudTransition } from "@/lib/sync/crud-state";
import { mockStore } from "@/lib/mock/mock-store";
import { randomUuid } from "@/lib/utils/uuid";

export const calendarEventMutations = {
  create: async (
    input: CreateCalendarEventInput & { _clientId?: string },
  ): Promise<CalendarEvent> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      return mockStore.addEvent({
        id: input._clientId,
        title: input.title,
        description: input.description || null,
        location: input.location || null,
        start_time: input.start_time,
        end_time: input.end_time,
        all_day: input.all_day || false,
        color: input.color || "#4B6CB7",
        category: input.category || null,
        recurrence_rule: input.recurrence_rule || null,
        remote_id: null,
        remote_calendar_id: null,
        etag: null,
        ics_uid: input.ics_uid || null,
        sync_state: null,
        is_archived: false,
        reminder_minutes: null,
        metadata: input.metadata || {},
      });
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    const eventId = input._clientId || randomUuid();

    // Default-new-event target (55-DESIGN): a brand-new Kagelin event has no home,
    // so it round-trips through the first-connected bidirectional calendar.
    // Recurring authored events stay local-only — never half-sync a series.
    let remoteCalendarId: string | null = null;
    let syncState: "pending_create" | null = null;
    if (!input.recurrence_rule) {
      const bidiId =
        await adapter.calendar.findFirstBidirectionalCalendarId(userId);
      if (bidiId) {
        remoteCalendarId = bidiId;
        syncState = "pending_create";
      }
    }

    return adapter.calendar.createEvent({
      id: eventId,
      user_id: userId,
      title: input.title,
      description: input.description || null,
      location: input.location || null,
      start_time: input.start_time,
      end_time: input.end_time,
      all_day: input.all_day || false,
      color: input.color || "#4B6CB7",
      category: input.category || null,
      recurrence_rule: input.recurrence_rule || null,
      ics_uid: input.ics_uid || null,
      remote_calendar_id: remoteCalendarId,
      sync_state: syncState,
      reminder_minutes: input.reminder_minutes ?? null,
      metadata: input.metadata || {},
    });
  },

  update: async (input: UpdateCalendarEventInput): Promise<CalendarEvent> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const { id, expectedVersion, ...updates } = input;

    if (isGuest) {
      const updated = mockStore.updateEvent(id, updates);
      if (!updated) throw new Error(`Calendar event ${id} not found`);
      return updated;
    }

    const adapter = getDataAdapter();

    const current = await adapter.calendar.getEvent(id);

    const syncUpdate = current?.remote_calendar_id
      ? { sync_state: applyCrudTransition(current.sync_state, "edit").newState }
      : {};

    return expectedVersion !== undefined
      ? adapter.calendar.updateEvent(
          id,
          { ...updates, ...syncUpdate },
          { expectedVersion },
        )
      : adapter.calendar.updateEvent(id, { ...updates, ...syncUpdate });
  },

  delete: async (id: string): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      mockStore.deleteEvent(id);
      return;
    }

    const adapter = getDataAdapter();

    const current = await adapter.calendar.getEvent(id);

    if (current?.remote_calendar_id) {
      const { newState, hardDelete } = applyCrudTransition(
        current.sync_state,
        "delete",
      );
      if (hardDelete) {
        await adapter.calendar.deleteEvent(id);
      } else {
        await adapter.calendar.updateEvent(id, { sync_state: newState });
      }
      return;
    }

    // Pure local event — soft delete per D-48-06
    await adapter.calendar.updateEvent(id, { is_archived: true });
  },
};
