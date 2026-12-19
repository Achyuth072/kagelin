"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { projectMutations } from "@/lib/mutations/project";
import { taskMutations } from "@/lib/mutations/task";
import {
  MEET_KAGELIN_PROJECT,
  meetKagelinSteps,
  stepDates,
} from "@/lib/meet-kagelin";
import { handleMutationError } from "@/lib/utils/mutation-error";
import { runAfterModalBack } from "@/lib/hooks/useBackNavigation";
import type { Project } from "@/lib/types/task";

// Normal rows through the normal save path, so sync and encryption apply.
export async function addMeetKagelinProject(options?: {
  projectClientId?: string;
}): Promise<Project> {
  const project = await projectMutations.create({
    ...MEET_KAGELIN_PROJECT,
    _clientId: options?.projectClientId ?? crypto.randomUUID(),
  });
  const today = new Date();
  const createdTaskIds: string[] = [];
  try {
    // One at a time: each insert reads the last day_order to append after it.
    for (const step of meetKagelinSteps()) {
      const { due_date, do_date } = stepDates(step, today);
      const task = await taskMutations.create({
        content: step.content,
        description: step.description,
        project_id: project.id,
        due_date: due_date ?? undefined,
        do_date: do_date ?? undefined,
        recurrence: step.recurrence,
      });
      createdTaskIds.push(task.id);
      for (const subtask of step.subtasks ?? []) {
        const created = await taskMutations.create({
          content: subtask,
          project_id: project.id,
          parent_id: task.id,
        });
        createdTaskIds.push(created.id);
      }
    }
  } catch (error) {
    // The project id is reused on retry, so leftover steps would be duplicated.
    await taskMutations.deleteMany(createdTaskIds).catch(() => {});
    await projectMutations.delete(project.id).catch(() => {});
    throw error;
  }
  return project;
}

// Shared per tab so a retry after unmount or from another screen reuses the
// same _clientId and dedupes instead of creating a duplicate project.
let pendingProjectClientId: string | null = null;

function getOrCreatePendingProjectClientId(): string {
  pendingProjectClientId ??= crypto.randomUUID();
  return pendingProjectClientId;
}

function clearPendingProjectClientId(projectClientId: string): void {
  if (pendingProjectClientId === projectClientId) {
    pendingProjectClientId = null;
  }
}

export function resetPendingMeetKagelinClientIdForTesting(): void {
  pendingProjectClientId = null;
}

export function useAddMeetKagelin() {
  const queryClient = useQueryClient();
  const router = useRouter();

  const mutation = useMutation({
    mutationKey: ["addMeetKagelin"],
    mutationFn: (projectClientId: string) =>
      addMeetKagelinProject({ projectClientId }),
    onSuccess: (_data, projectClientId) => {
      clearPendingProjectClientId(projectClientId);
    },
    onError: handleMutationError,
    onSettled: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
        queryClient.invalidateQueries({ queryKey: ["tasks"] }),
        queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] }),
      ]);
    },
  });

  // Awaited rather than onSuccess: the sheet or menu that started it may
  // unmount before the save finishes.
  const addAndOpen = async (closeSheet?: () => void) => {
    if (mutation.isPending) return null;
    const projectClientId = getOrCreatePendingProjectClientId();
    // onError already reports a failure; keep pendingProjectClientId so a retry
    // reuses the same _clientId instead of creating a duplicate project.
    const project = await mutation
      .mutateAsync(projectClientId)
      .catch(() => null);
    if (!project) return null;
    // Clear here too: TanStack Query skips observer onSuccess after unmount.
    clearPendingProjectClientId(projectClientId);

    closeSheet?.();
    runAfterModalBack(() => router.push(`/?project=${project.id}`));
    return project;
  };

  return { addAndOpen, isPending: mutation.isPending };
}
