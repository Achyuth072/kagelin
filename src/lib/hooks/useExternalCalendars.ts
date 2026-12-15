"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useOptionalAuth } from "@/components/AuthProvider";
import type {
  ExternalCalendar,
  UpdateExternalCalendarInput,
} from "@/lib/types/external-calendar";

export const EXTERNAL_CALENDARS_QUERY_KEY = ["external-calendars"] as const;

export function isProjectBoundToVTodo(
  externalCalendars: ExternalCalendar[],
  projectId: string | null | undefined,
): boolean {
  if (!projectId) return false;
  return externalCalendars.some(
    (c) =>
      c.component_type === "vtodo" &&
      c.linked_project_id === projectId &&
      c.sync_enabled,
  );
}

export function useExternalCalendars() {
  const auth = useOptionalAuth();
  const isGuestMode = auth?.isGuestMode ?? false;
  const user = auth?.user ?? null;

  return useQuery<ExternalCalendar[]>({
    queryKey: EXTERNAL_CALENDARS_QUERY_KEY,
    queryFn: () => getDataAdapter().calendar.listExternalCalendars(),
    enabled: !isGuestMode && Boolean(user),
    staleTime: 30_000,
  });
}

export function useUpsertExternalCalendar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      getDataAdapter().calendar.upsertExternalCalendar(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EXTERNAL_CALENDARS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useUpdateExternalCalendar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      updates,
    }: {
      id: string;
      updates: Omit<UpdateExternalCalendarInput, "id">;
    }) => getDataAdapter().calendar.updateExternalCalendar(id, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EXTERNAL_CALENDARS_QUERY_KEY });
    },
  });
}

export function useDisconnectCalDavCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      calendar,
      remainingForConnection,
    }: {
      calendar: ExternalCalendar;
      remainingForConnection: number;
    }) => {
      const adapter = getDataAdapter();
      if (calendar.component_type === "vtodo" && calendar.linked_project_id) {
        await adapter.tasks.unlinkProjectTasks(calendar.linked_project_id);
      }
      await adapter.calendar.deleteExternalCalendar(calendar.id);
      if (calendar.connection_id && remainingForConnection === 0) {
        const proxyBase = adapter.profile.getCalDavProxyBasePath();
        await fetch(
          `${proxyBase}/connections/${encodeURIComponent(calendar.connection_id)}`,
          { method: "DELETE" },
        );
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: EXTERNAL_CALENDARS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}
