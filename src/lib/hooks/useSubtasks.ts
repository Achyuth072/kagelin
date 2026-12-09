"use client";

import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import type { Task } from "@/lib/types/task";

/**
 * Fetches all subtasks for a given parent task.
 */
export function useSubtasks<TData = Task[]>(
  parentId: string | null | undefined,
  options?: { select?: (data: Task[]) => TData },
) {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["subtasks", parentId, isGuestMode],
    select: options?.select,
    initialData: () => {
      const isGuest =
        isGuestMode ||
        (typeof window !== "undefined" &&
          localStorage.getItem("kanso_guest_mode") === "true");
      if (isGuest && parentId) {
        return mockStore
          .getTasks()
          .filter((t) => t.parent_id === parentId)
          .sort(
            (a, b) =>
              (a.day_order ?? 0) - (b.day_order ?? 0) ||
              a.created_at.localeCompare(b.created_at),
          );
      }
      return undefined;
    },
    queryFn: async (): Promise<Task[]> => {
      if (!parentId) return [];

      if (isGuestMode) {
        return mockStore
          .getTasks()
          .filter((t) => t.parent_id === parentId)
          .sort(
            (a, b) =>
              (a.day_order ?? 0) - (b.day_order ?? 0) ||
              a.created_at.localeCompare(b.created_at),
          );
      }

      return getDataAdapter().tasks.listSubtasks(parentId, { ordered: true });
    },
    enabled: !!parentId,
  });
}
