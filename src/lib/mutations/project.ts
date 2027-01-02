import { getDataAdapter } from "@/lib/data";
import { mockStore } from "@/lib/mock/mock-store";
import type { Project } from "@/lib/types/task";
import { enqueueTaskTombstones } from "./task";
import { randomUuid } from "@/lib/utils/uuid";

export interface CreateProjectInput {
  name: string;
  color: string;
  viewStyle?: "list" | "board";
}

export interface UpdateProjectInput {
  id: string;
  name?: string;
  color?: string;
  is_archived?: boolean;
  expectedVersion?: number;
}

export type ArchiveProjectInput =
  { id: string; expectedVersion?: number } | string;

export const projectMutations = {
  create: async (
    input: CreateProjectInput & { _clientId?: string },
  ): Promise<Project> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    const viewStyle = input.viewStyle ?? "list";

    if (isGuest) {
      return mockStore.addProject({
        id: input._clientId,
        name: input.name,
        color: input.color,
        view_style: viewStyle,
        is_inbox: false,
        is_archived: false,
      });
    }

    const adapter = getDataAdapter();
    const userId = await adapter.auth.getUserId();
    if (!userId) throw new Error("Not authenticated");

    return adapter.tasks.createProject({
      id: input._clientId || randomUuid(),
      user_id: userId,
      name: input.name,
      color: input.color,
      view_style: viewStyle,
      is_inbox: false,
      is_archived: false,
    });
  },

  update: async (input: UpdateProjectInput): Promise<Project> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";
    const { id, expectedVersion, ...updates } = input;

    if (isGuest) {
      const updatedProject = mockStore.updateProject(id, updates);
      if (!updatedProject) throw new Error("Project not found");
      return updatedProject;
    }

    return expectedVersion !== undefined
      ? getDataAdapter().tasks.updateProject(id, updates, { expectedVersion })
      : getDataAdapter().tasks.updateProject(id, updates);
  },

  archive: async (input: ArchiveProjectInput): Promise<Project> => {
    const id = typeof input === "string" ? input : input.id;
    const expectedVersion =
      typeof input === "string" ? undefined : input.expectedVersion;
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      const project = mockStore.updateProject(id, { is_archived: true });
      if (!project) throw new Error("Project not found");
      return project;
    }

    return expectedVersion !== undefined
      ? getDataAdapter().tasks.updateProject(
          id,
          { is_archived: true },
          { expectedVersion },
        )
      : getDataAdapter().tasks.updateProject(id, { is_archived: true });
  },

  moveTasksToInbox: async (projectId: string): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      // fallback in case mockStore doesn't implement it yet
      mockStore.moveTasksToInbox?.(projectId);
      return;
    }

    await getDataAdapter().tasks.moveTasksToInbox(projectId);
  },

  deleteProjectTasks: async (projectId: string): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      mockStore.deleteTasksByProject?.(projectId);
      return;
    }

    await getDataAdapter().tasks.deleteTasksForProject(projectId);
  },

  unarchive: async (id: string): Promise<Project> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      const project = mockStore.updateProject(id, { is_archived: false });
      if (!project) throw new Error("Project not found");
      return project;
    }

    return getDataAdapter().tasks.updateProject(id, { is_archived: false });
  },

  delete: async (id: string): Promise<void> => {
    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      mockStore.deleteProject(id);
      return;
    }

    await getDataAdapter().tasks.deleteProject(id);
  },

  deleteMany: async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;

    const isGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    if (isGuest) {
      mockStore.deleteProjects(ids);
      return;
    }

    await getDataAdapter().tasks.deleteProjects(ids);
  },

  unlink: async (projectId: string): Promise<void> => {
    const adapter = getDataAdapter();
    const calendars = await adapter.calendar.listExternalCalendars();
    const boundCal = calendars.find(
      (c) => c.component_type === "vtodo" && c.linked_project_id === projectId,
    );
    await adapter.tasks.unlinkProjectTasks(projectId);
    if (boundCal) {
      await adapter.calendar.deleteExternalCalendar(boundCal.id);
    }
  },

  deleteWithRemoteTasks: async (projectId: string): Promise<void> => {
    const adapter = getDataAdapter();
    const calendars = await adapter.calendar.listExternalCalendars();
    const boundCal = calendars.find(
      (c) => c.component_type === "vtodo" && c.linked_project_id === projectId,
    );

    if (boundCal) {
      const syncedTasks = await adapter.tasks.listTasksByRemoteCalendar(
        boundCal.id,
      );
      await enqueueTaskTombstones(adapter, syncedTasks);
    }

    await adapter.tasks.deleteTasksForProject(projectId);
    await adapter.tasks.deleteProject(projectId);
  },
};
