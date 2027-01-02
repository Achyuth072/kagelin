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
import { randomUuid } from "@/lib/utils/uuid";

export async function addMeetKagelinProject(options?: {
  projectClientId?: string;
}): Promise<Project> {
  const project = await projectMutations.create({
    ...MEET_KAGELIN_PROJECT,
    _clientId: options?.projectClientId ?? randomUuid(),
  });
  const today = new Date();
  const createdTaskIds: string[] = [];
  try {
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
    await taskMutations.deleteMany(createdTaskIds).catch(() => {});
    await projectMutations.delete(project.id).catch(() => {});
    throw error;
  }
  return project;
}

let pendingProjectClientId: string | null = null;

function getOrCreatePendingProjectClientId(): string {
  pendingProjectClientId ??= randomUuid();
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

  const addAndOpen = async (closeSheet?: () => void) => {
    if (mutation.isPending) return null;
    const projectClientId = getOrCreatePendingProjectClientId();
    const project = await mutation
      .mutateAsync(projectClientId)
      .catch(() => null);
    if (!project) return null;
    clearPendingProjectClientId(projectClientId);

    closeSheet?.();
    runAfterModalBack(() => router.push(`/?project=${project.id}`));
    return project;
  };

  return { addAndOpen, isPending: mutation.isPending };
}
