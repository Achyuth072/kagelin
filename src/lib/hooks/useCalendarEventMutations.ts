"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { calendarEventMutations } from "@/lib/mutations/calendar-event";
import { useCalendarStore } from "@/lib/calendar/store";
import { notifyLocalEdit } from "@/lib/sync/sync-scheduler";
import { findCachedEntityVersion } from "@/lib/query-mutation-cache";
import { applyReadableUpdate } from "@/lib/crypto/unreadable";
import { notify } from "@/lib/notify";
import { useUiStore } from "@/lib/store/uiStore";
import {
  deriveDayCapacitySummary,
  getDailyCapacityWarningMessage,
} from "@/lib/utils/dayContext";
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
import { randomUuid } from "@/lib/utils/uuid";

function collectUniqueEvents(
  snapshots: [readonly unknown[], CalendarEvent[] | undefined][],
): CalendarEvent[] {
  const byId = new Map<string, CalendarEvent>();
  for (const [, list] of snapshots) {
    if (!list) continue;
    for (const event of list) {
      byId.set(event.id, event);
    }
  }
  return Array.from(byId.values());
}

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
      const beforeSnapshots = queryClient.getQueriesData<CalendarEvent[]>({
        queryKey: ["calendar-events"],
      });
      const beforeEvents = collectUniqueEvents(beforeSnapshots);
      const tempId = input._clientId || randomUuid();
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

      const dailyCapacityHours = useUiStore.getState().dailyCapacityHours;
      if (dailyCapacityHours > 0) {
        const nowDate = new Date(now);
        const beforeSummary = deriveDayCapacitySummary(
          beforeEvents,
          nowDate,
          dailyCapacityHours,
        );
        const afterSummary = deriveDayCapacitySummary(
          [...beforeEvents, optimisticEvent],
          nowDate,
          dailyCapacityHours,
        );
        const warning = getDailyCapacityWarningMessage({
          beforeMeetingMinutes: beforeSummary.meetingMinutes,
          afterMeetingMinutes: afterSummary.meetingMinutes,
          dailyCapacityHours,
        });
        if (warning) {
          notify.warning(warning, { id: "daily-capacity-warning" });
        }
      }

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

      const dailyCapacityHours = useUiStore.getState().dailyCapacityHours;
      if (dailyCapacityHours > 0 && existing) {
        const beforeEvents = collectUniqueEvents(snapshots);
        const afterEvents = beforeEvents.map((e) =>
          e.id === id ? applyReadableUpdate(e, updates) : e,
        );
        const nowDate = new Date();
        const beforeSummary = deriveDayCapacitySummary(
          beforeEvents,
          nowDate,
          dailyCapacityHours,
        );
        const afterSummary = deriveDayCapacitySummary(
          afterEvents,
          nowDate,
          dailyCapacityHours,
        );
        const warning = getDailyCapacityWarningMessage({
          beforeMeetingMinutes: beforeSummary.meetingMinutes,
          afterMeetingMinutes: afterSummary.meetingMinutes,
          dailyCapacityHours,
        });
        if (warning) {
          notify.warning(warning, { id: "daily-capacity-warning" });
        }
      }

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
