"use client";

import { compareReadable } from "@/lib/crypto/unreadable";
import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import type { Project } from "@/lib/types/task";

export function useProjects() {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["projects", isGuestMode],
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    queryFn: async (): Promise<Project[]> => {
      if (isGuestMode) {
        const active = mockStore.getProjects().filter((p) => !p.is_archived);
        const inbox = active.filter((p) => p.is_inbox);
        const rest = active
          .filter((p) => !p.is_inbox)
          .sort((a, b) => compareReadable(a.name, b.name));
        return [...inbox, ...rest];
      }

      // Name is encrypted at rest; sorted client-side.
      const projects = await getDataAdapter().tasks.listProjects({
        isArchived: false,
      });
      const inbox = projects.filter((p) => p.is_inbox);
      const rest = projects
        .filter((p) => !p.is_inbox)
        .sort((a, b) => compareReadable(a.name, b.name));
      return [...inbox, ...rest];
    },
  });
}

export function useProject(projectId: string | null) {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["project", projectId, isGuestMode],
    queryFn: async (): Promise<Project | null> => {
      if (!projectId) return null;

      if (isGuestMode) {
        return mockStore.getProject(projectId);
      }

      return getDataAdapter().tasks.getProject(projectId);
    },
    enabled: !!projectId,
  });
}

export function useArchivedProjects() {
  const { isGuestMode } = useAuth();

  return useQuery({
    queryKey: ["projects", "archived", isGuestMode],
    queryFn: async (): Promise<Project[]> => {
      if (isGuestMode) {
        return mockStore
          .getProjects()
          .filter((p) => p.is_archived)
          .sort((a, b) => compareReadable(a.name, b.name));
      }

      const data = await getDataAdapter().tasks.listProjects({
        isArchived: true,
      });

      // Name is encrypted at rest; sorted client-side.
      return data.sort((a, b) => compareReadable(a.name, b.name));
    },
  });
}
