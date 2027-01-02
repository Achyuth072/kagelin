"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { getDataAdapter } from "@/lib/data";
import type { LabelRecord, TaskLabelLink } from "@/lib/data/types";
import { mockStore } from "@/lib/mock/mock-store";
import { notify } from "@/lib/notify";
import {
  isContentKeyRetiredError,
  isContentKeyUnavailableError,
} from "@/lib/supabase/wrapClient";
import { handleMutationError } from "@/lib/utils/mutation-error";
import { randomUuid } from "@/lib/utils/uuid";

const DEFAULT_LABEL_COLOR = "#D0BCFF";

export interface AttachTaskLabelsInput {
  taskId: string;
  names: string[];
}

function dedupeLabelNames(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function useLabels() {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["labels", isGuestMode],
    queryFn: async (): Promise<LabelRecord[]> => {
      if (isGuestMode) {
        return mockStore.getLabels();
      }
      return getDataAdapter().tasks.listLabels();
    },
  });
}

export function useAttachTaskLabels() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["attachTaskLabels"],
    mutationFn: async ({
      taskId,
      names,
    }: AttachTaskLabelsInput): Promise<void> => {
      const uniqueNames = dedupeLabelNames(names);
      if (uniqueNames.length === 0) return;

      if (isGuestMode) {
        const existing = mockStore.getLabels();
        const byLowerName = new Map<string, string>();
        for (const label of existing) {
          if (label.name === null) continue;
          byLowerName.set(label.name.toLowerCase(), label.id);
        }

        const rows: TaskLabelLink[] = [];
        for (const name of uniqueNames) {
          const key = name.toLowerCase();
          let labelId = byLowerName.get(key);
          if (!labelId) {
            const created = mockStore.addLabel({
              id: randomUuid(),
              name,
              color: DEFAULT_LABEL_COLOR,
            });
            labelId = created.id;
            byLowerName.set(key, labelId);
          }
          rows.push({ task_id: taskId, label_id: labelId });
        }

        mockStore.upsertTaskLabels(rows);
        return;
      }

      const adapter = getDataAdapter();
      const existing = await adapter.tasks.listLabels();
      const byLowerName = new Map<string, string>();
      for (const label of existing) {
        if (label.name === null) continue;
        byLowerName.set(label.name.toLowerCase(), label.id);
      }

      const missingNames = uniqueNames.filter(
        (name) => !byLowerName.has(name.toLowerCase()),
      );

      if (missingNames.length > 0) {
        const userId = await adapter.auth.getUserId();
        if (!userId) {
          throw new Error("Not authenticated");
        }

        for (const name of missingNames) {
          const created = await adapter.tasks.createLabel({
            id: randomUuid(),
            user_id: userId,
            name,
            color: DEFAULT_LABEL_COLOR,
          });
          byLowerName.set(name.toLowerCase(), created.id);
        }
      }

      const rows: TaskLabelLink[] = [];
      for (const name of uniqueNames) {
        const labelId = byLowerName.get(name.toLowerCase());
        if (labelId) {
          rows.push({ task_id: taskId, label_id: labelId });
        }
      }

      if (rows.length > 0) {
        await adapter.tasks.upsertTaskLabels(rows);
      }
    },
    onError: (err) => {
      console.error("Failed to attach task labels:", err);
      if (isContentKeyUnavailableError(err) || isContentKeyRetiredError(err)) {
        handleMutationError(err);
        return;
      }
      notify.error("Task saved, but labels could not be attached.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["labels"] });
    },
  });
}
