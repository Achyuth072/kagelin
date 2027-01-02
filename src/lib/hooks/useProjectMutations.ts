"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { handleMutationError } from "@/lib/utils/mutation-error";
import { findCachedEntityVersion } from "@/lib/query-mutation-cache";
import { applyReadableUpdate } from "@/lib/crypto/unreadable";
import {
  capturePreviousFields,
  type RollbackDescriptor,
} from "@/lib/sync/mutation-rollback";
import type { Project } from "@/lib/types/task";
import {
  projectMutations,
  type ArchiveProjectInput,
  type CreateProjectInput,
  type UpdateProjectInput,
} from "@/lib/mutations/project";
import { randomUuid } from "@/lib/utils/uuid";

export function useCreateProject() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["createProject"],
    scope: { id: "projects" },
    mutationFn: projectMutations.create,
    onMutate: async (
      newProject: CreateProjectInput & { _clientId?: string },
    ) => {
      await queryClient.cancelQueries({ queryKey: ["projects"] });

      const clientId = newProject._clientId || randomUuid();
      newProject._clientId = clientId;
      const now = new Date().toISOString();

      const optimisticProject: Project = {
        id: clientId,
        user_id: isGuestMode ? "guest" : "",
        name: newProject.name,
        color: newProject.color,
        view_style: newProject.viewStyle ?? "list",
        is_inbox: false,
        is_archived: false,
        version: 1,
        created_at: now,
        updated_at: now,
      };

      queryClient.setQueryData<Project[]>(["projects", isGuestMode], (old) => [
        ...(old || []),
        optimisticProject,
      ]);

      return {
        rollback: {
          kind: "createProject",
          clientId,
        } satisfies RollbackDescriptor,
        tempId: clientId,
      };
    },
    onSuccess: (createdProject, _newProject, context) => {
      if (!createdProject) return;
      queryClient.setQueryData<Project[]>(["projects", isGuestMode], (old) =>
        old?.map((p) =>
          p.id === (context?.tempId ?? createdProject.id) ? createdProject : p,
        ),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useUpdateProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["updateProject"],
    scope: { id: "projects" },
    mutationFn: projectMutations.update,
    onMutate: async (input: UpdateProjectInput) => {
      await queryClient.cancelQueries({ queryKey: ["projects"] });

      const snapshot = queryClient.getQueriesData<Project[]>({
        queryKey: ["projects"],
      });

      if (input.expectedVersion === undefined) {
        const cachedVersion = findCachedEntityVersion(snapshot, input.id);
        if (cachedVersion !== undefined) {
          input.expectedVersion = cachedVersion;
        }
      }

      const { id, expectedVersion: _expectedVersion, ...updates } = input;
      const existing = snapshot
        .flatMap(([, list]) => list ?? [])
        .find((p) => p.id === id);
      const previousFields = capturePreviousFields(existing, updates);

      snapshot.forEach(([key]) => {
        queryClient.setQueryData<Project[]>(key, (old) =>
          old?.map((p) => (p.id === id ? applyReadableUpdate(p, updates) : p)),
        );
      });

      return {
        rollback: {
          kind: "patchProject",
          id,
          previousFields,
        } satisfies RollbackDescriptor,
      };
    },
    onSuccess: (updatedProject) => {
      if (!updatedProject) return;
      queryClient.setQueriesData<Project[]>({ queryKey: ["projects"] }, (old) =>
        old?.map((p) => (p.id === updatedProject.id ? updatedProject : p)),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useArchiveProject() {
  const queryClient = useQueryClient();
  const { isGuestMode } = useAuth();

  return useMutation({
    mutationKey: ["archiveProject"],
    scope: { id: "projects" },
    mutationFn: projectMutations.archive,
    onMutate: async (input: ArchiveProjectInput) => {
      await queryClient.cancelQueries({ queryKey: ["projects"] });

      const id = typeof input === "string" ? input : input.id;
      const allSnapshots = queryClient.getQueriesData<Project[]>({
        queryKey: ["projects"],
      });

      if (
        typeof input === "object" &&
        input !== null &&
        input.expectedVersion === undefined
      ) {
        const cachedVersion = findCachedEntityVersion(allSnapshots, id);
        if (cachedVersion !== undefined) {
          input.expectedVersion = cachedVersion;
        }
      }

      const previousProjects = queryClient.getQueryData<Project[]>([
        "projects",
        isGuestMode,
      ]);
      const existing =
        previousProjects?.find((p) => p.id === id) ??
        allSnapshots.flatMap(([, list]) => list ?? []).find((p) => p.id === id);

      queryClient.setQueryData<Project[]>(["projects", isGuestMode], (old) =>
        old?.filter((project) => project.id !== id),
      );

      return existing
        ? {
            rollback: {
              kind: "archiveProject",
              project: existing,
            } satisfies RollbackDescriptor,
          }
        : {};
    },
    onSuccess: (archivedProject) => {
      if (!archivedProject) return;
      queryClient.setQueriesData<Project[]>({ queryKey: ["projects"] }, (old) =>
        old?.map((p) => (p.id === archivedProject.id ? archivedProject : p)),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useMoveTasksToInbox() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["moveTasksToInbox"],
    mutationFn: projectMutations.moveTasksToInbox,
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useDeleteProjectTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["deleteProjectTasks"],
    mutationFn: projectMutations.deleteProjectTasks,
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useUnarchiveProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["unarchiveProject"],
    mutationFn: projectMutations.unarchive,
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useHardDeleteProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["deleteProject"],
    mutationFn: projectMutations.delete,
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

export function useUnlinkProject() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["unlinkProject"],
    mutationFn: projectMutations.unlink,
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["external-calendars"] });
    },
  });
}

export function useDeleteProjectWithRemoteTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["deleteProjectWithRemoteTasks"],
    mutationFn: projectMutations.deleteWithRemoteTasks,
    onError: (err) => {
      handleMutationError(err);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["external-calendars"] });
    },
  });
}
