"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { calendarEventMutations } from "@/lib/mutations/calendar-event";
import { useCalendarStore } from "@/lib/calendar/store";
import { notifyLocalEdit } from "@/lib/sync/sync-scheduler";
import { findCachedEntityVersion } from "@/lib/query-mutation-cache";
import { applyReadableUpdate } from "@/lib/crypto/unreadable";
import {
  capturePreviousFields,
  type RollbackDescriptor,
} from "@/lib/sync/mutation-rollback";
import {
  toCalendarEventUI,
  toPartialCalendarEventUI,
} from "@/lib/types/calendar-event";
import type {
  CreateCalendarEventInput,
  UpdateCalendarEventInput,
  CalendarEvent,
} from "@/lib/types/calendar-event";

export function useCreateCalendarEvent() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["createCalendarEvent"],
    scope: { id: "calendar-events" },
    mutationFn: (input: CreateCalendarEventInput & { _clientId?: string }) =>
      calendarEventMutations.create(input),
    onMutate: async (
      input: CreateCalendarEventInput & { _clientId?: string },
    ) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const tempId = input._clientId || crypto.randomUUID();
      input._clientId = tempId;
      const now = new Date().toISOString();

      const optimisticEvent: CalendarEvent = {
        id: tempId,
        user_id: isGuestMode ? "guest" : "",
        title: input.title,
        description: input.description ?? null,
        location: input.location ?? null,
        start_time: input.start_time,
        end_time: input.end_time,
        all_day: input.all_day ?? false,
        color: input.color ?? "#4B6CB7",
        category: input.category ?? null,
        recurrence_rule: input.recurrence_rule ?? null,
        remote_id: null,
        remote_calendar_id: null,
        etag: null,
        ics_uid: input.ics_uid ?? null,
        sync_state: null,
        is_archived: false,
        reminder_minutes: input.reminder_minutes ?? null,
        metadata: input.metadata ?? {},
        version: 1,
        created_at: now,
        updated_at: now,
      };

      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) => [...(old ?? []), optimisticEvent],
      );
      useCalendarStore.getState().addEvent(toCalendarEventUI(optimisticEvent));

      return {
        rollback: {
          kind: "createCalendarEvent",
          clientId: tempId,
        } satisfies RollbackDescriptor,
        tempId,
      };
    },
    onSuccess: (data: CalendarEvent, _input, context) => {
      if (context?.tempId && data.id !== context.tempId) {
        queryClient.setQueriesData<CalendarEvent[]>(
          { queryKey: ["calendar-events"] },
          (old) => old?.map((e) => (e.id === context.tempId ? data : e)),
        );
        useCalendarStore
          .getState()
          .updateEvent(context.tempId, toCalendarEventUI(data));
      }
      notifyLocalEdit();
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
    },
  });
}

export function useUpdateCalendarEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["updateCalendarEvent"],
    scope: { id: "calendar-events" },
    mutationFn: (input: UpdateCalendarEventInput) =>
      calendarEventMutations.update(input),
    onMutate: async (input: UpdateCalendarEventInput) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const snapshots = queryClient.getQueriesData<CalendarEvent[]>({
        queryKey: ["calendar-events"],
      });
      if (input.expectedVersion === undefined) {
        const cachedVersion = findCachedEntityVersion(snapshots, input.id);
        if (cachedVersion !== undefined) {
          input.expectedVersion = cachedVersion;
        }
      }
      const { id, expectedVersion: _expectedVersion, ...updates } = input;
      const existing = snapshots
        .flatMap(([, list]) => list ?? [])
        .find((e) => e.id === id);
      const previousFields = capturePreviousFields(existing, updates);

      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) =>
          old?.map((e) => (e.id === id ? applyReadableUpdate(e, updates) : e)),
      );
      useCalendarStore
        .getState()
        .updateEvent(id, toPartialCalendarEventUI(updates));

      return {
        rollback: {
          kind: "patchCalendarEvent",
          id,
          previousFields,
        } satisfies RollbackDescriptor,
      };
    },
    onSuccess: (data: CalendarEvent) => {
      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) => old?.map((e) => (e.id === data.id ? data : e)),
      );
      useCalendarStore.getState().updateEvent(data.id, toCalendarEventUI(data));
      notifyLocalEdit();
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });
}

export function useDeleteCalendarEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["deleteCalendarEvent"],
    scope: { id: "calendar-events" },
    mutationFn: (id: string) => calendarEventMutations.delete(id),
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: ["calendar-events"] });
      const snapshots = queryClient.getQueriesData<CalendarEvent[]>({
        queryKey: ["calendar-events"],
      });
      const existing = snapshots
        .flatMap(([, list]) => list ?? [])
        .find((e) => e.id === id);

      queryClient.setQueriesData<CalendarEvent[]>(
        { queryKey: ["calendar-events"] },
        (old) => old?.filter((e) => e.id !== id),
      );
      useCalendarStore.getState().deleteEvent(id);

      return existing
        ? {
            rollback: {
              kind: "deleteCalendarEvent",
              event: existing,
            } satisfies RollbackDescriptor,
          }
        : {};
    },
    onSuccess: () => notifyLocalEdit(),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });
}
