import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  addMeetKagelinProject,
  resetPendingMeetKagelinClientIdForTesting,
  useAddMeetKagelin,
} from "@/lib/hooks/useAddMeetKagelin";
import { mockStore } from "@/lib/mock/mock-store";
import { wrapSupabaseClient } from "@/lib/supabase/wrapClient";
import { FIELD_MAP } from "@/lib/supabase/fieldMap";
import { generateMasterKey } from "@/lib/crypto/masterKey";
import { isCiphertext } from "@/lib/crypto/contentCipher";
import { createFakeSupabaseClient } from "../support/fakeSupabaseClient";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(),
}));

import { createClient } from "@/lib/supabase/client";

const mockCreateClient = vi.mocked(createClient);

const keyStoreState: { key: Uint8Array | null } = { key: null };
vi.mock("@/lib/crypto/keyChainMark", () => ({
  keyChainMark: {
    load: vi.fn(async () => ({ keyId: 0, sealedV2: false })),
    raise: vi.fn(async () => {}),
  },
}));

vi.mock("@/lib/crypto/keyStore", () => ({
  keyStore: {
    load: vi.fn(async () => keyStoreState.key),
    loadKeyring: vi.fn(async () =>
      keyStoreState.key
        ? { keyId: "1", key: keyStoreState.key, retired: {} }
        : null,
    ),
    save: vi.fn(async () => {}),
    clear: vi.fn(async () => {}),
  },
}));

describe("addMeetKagelinProject", () => {
  afterEach(() => {
    resetPendingMeetKagelinClientIdForTesting();
  });

  describe("guest", () => {
    beforeEach(() => {
      localStorage.setItem("kanso_guest_mode", "true");
      mockStore.clearData();
    });

    it("adds the Meet Kagelin project with its steps as the guest's own tasks", async () => {
      const project = await addMeetKagelinProject();

      expect(project.name).toBe("Meet Kagelin");
      const tasks = mockStore
        .getTasks()
        .filter((t) => t.project_id === project.id);
      const steps = tasks.filter((t) => !t.parent_id);
      expect(steps.map((t) => t.content)).toContain("Break into steps");
      expect(steps).toHaveLength(9);

      const parent = steps.find((t) => t.content === "Break into steps")!;
      expect(tasks.filter((t) => t.parent_id === parent.id)).toHaveLength(2);

      const weekly = steps.find((t) => t.content === "Plan your week")!;
      expect(weekly.recurrence).toEqual({ freq: "WEEKLY", interval: 1 });
      expect(new Date(weekly.due_date!).toDateString()).toBe(
        new Date().toDateString(),
      );

      // Chosen by the user, so Start fresh must not treat it as demo data.
      expect(mockStore.isSeedId(project.id)).toBe(false);
      expect(tasks.some((t) => mockStore.isSeedId(t.id))).toBe(false);
    });

    it("dedupes retried project creation with the same caller-scoped projectClientId", async () => {
      const clientId = crypto.randomUUID();
      const first = await addMeetKagelinProject({ projectClientId: clientId });
      const second = await addMeetKagelinProject({ projectClientId: clientId });

      expect(first.id).toBe(clientId);
      expect(second.id).toBe(clientId);
      expect(mockStore.getProjects()).toHaveLength(1);
    });

    it("rolls back a partial add so a retry does not duplicate steps", async () => {
      const originalAddTasks = mockStore.addTasks.bind(mockStore);
      let calls = 0;
      const spy = vi.spyOn(mockStore, "addTasks").mockImplementation((t) => {
        calls += 1;
        if (calls === 3) throw new Error("Simulated step failure");
        return originalAddTasks(t);
      });
      const clientId = crypto.randomUUID();

      try {
        await expect(
          addMeetKagelinProject({ projectClientId: clientId }),
        ).rejects.toThrow("Simulated step failure");
        expect(mockStore.getProjects()).toHaveLength(0);
        expect(mockStore.getTasks()).toHaveLength(0);

        const project = await addMeetKagelinProject({
          projectClientId: clientId,
        });
        expect(project.id).toBe(clientId);
        expect(mockStore.getProjects()).toHaveLength(1);
        expect(
          mockStore.getTasks().filter((t) => t.project_id === clientId),
        ).toHaveLength(11);
      } finally {
        spy.mockRestore();
      }
    });

    it("reuses _clientId across UI retries after a failure and mints a fresh one after success", async () => {
      const queryClient = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
      });
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          children,
        );

      const originalCreate = mockStore.addProject.bind(mockStore);
      let failOnce = true;
      const seenIds: string[] = [];
      const addProjectSpy = vi
        .spyOn(mockStore, "addProject")
        .mockImplementation((input) => {
          if (input.id) seenIds.push(input.id);
          const created = originalCreate(input);
          if (failOnce) {
            failOnce = false;
            throw new Error("Simulated post-insert drop");
          }
          return created;
        });

      try {
        const { result } = renderHook(() => useAddMeetKagelin(), { wrapper });

        // First click fails after project was persisted
        await act(async () => {
          const project = await result.current.addAndOpen();
          expect(project).toBeNull();
        });

        // Retry after failure must reuse the same clientId and not duplicate
        await act(async () => {
          const project = await result.current.addAndOpen();
          expect(project).not.toBeNull();
        });

        expect(seenIds).toHaveLength(2);
        expect(seenIds[1]).toBe(seenIds[0]);
        expect(mockStore.getProjects()).toHaveLength(1);

        // After success, a deliberate second call gets a fresh clientId
        await act(async () => {
          const project = await result.current.addAndOpen();
          expect(project).not.toBeNull();
        });

        expect(seenIds).toHaveLength(3);
        expect(seenIds[2]).not.toBe(seenIds[0]);
        expect(mockStore.getProjects()).toHaveLength(2);
      } finally {
        addProjectSpy.mockRestore();
      }
    });

    it("reuses _clientId across unmount and remount after a failure", async () => {
      const queryClient = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
      });
      const wrapper = ({ children }: { children: React.ReactNode }) =>
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          children,
        );

      const originalCreate = mockStore.addProject.bind(mockStore);
      let failOnce = true;
      const seenIds: string[] = [];
      const addProjectSpy = vi
        .spyOn(mockStore, "addProject")
        .mockImplementation((input) => {
          if (input.id) seenIds.push(input.id);
          const created = originalCreate(input);
          if (failOnce) {
            failOnce = false;
            throw new Error("Simulated post-insert drop");
          }
          return created;
        });

      try {
        const first = renderHook(() => useAddMeetKagelin(), { wrapper });
        await act(async () => {
          const project = await first.result.current.addAndOpen();
          expect(project).toBeNull();
        });
        first.unmount();

        const second = renderHook(() => useAddMeetKagelin(), { wrapper });
        await act(async () => {
          const project = await second.result.current.addAndOpen();
          expect(project).not.toBeNull();
        });

        expect(seenIds).toHaveLength(2);
        expect(seenIds[1]).toBe(seenIds[0]);
        expect(mockStore.getProjects()).toHaveLength(1);
      } finally {
        addProjectSpy.mockRestore();
      }
    });
  });

  describe("account, with real encryption", () => {
    beforeEach(async () => {
      localStorage.removeItem("kanso_guest_mode");
      keyStoreState.key = await generateMasterKey();
    });

    it("saves the project and steps through the normal path, encrypted", async () => {
      const raw = createFakeSupabaseClient({ projects: [], tasks: [] });
      mockCreateClient.mockReturnValue(wrapSupabaseClient(raw, FIELD_MAP));

      const project = await addMeetKagelinProject();

      expect(project.name).toBe("Meet Kagelin");
      const projectRow = raw.rawRows("projects")[0];
      expect(isCiphertext(projectRow.name as string)).toBe(true);
      const taskRows = raw.rawRows("tasks");
      expect(taskRows).toHaveLength(11);
      for (const row of taskRows) {
        expect(row.project_id).toBe(project.id);
        expect(isCiphertext(row.content as string)).toBe(true);
      }
    });

    it("reuses _clientId on retry and dedupes on Postgres 23505 conflict", async () => {
      const clientId = crypto.randomUUID();
      const raw: ReturnType<typeof createFakeSupabaseClient> =
        createFakeSupabaseClient(
          { projects: [], tasks: [] },
          {
            failWrite: ({ table, kind, payload }) => {
              if (table === "projects" && kind === "insert") {
                const id = (payload as { id?: string }).id;
                if (
                  raw
                    .rawRows("projects")
                    .some((r: { id?: unknown }) => r.id === id)
                ) {
                  return { code: "23505", message: "duplicate key value" };
                }
              }
              return null;
            },
          },
        );
      mockCreateClient.mockReturnValue(wrapSupabaseClient(raw, FIELD_MAP));

      const first = await addMeetKagelinProject({ projectClientId: clientId });
      const second = await addMeetKagelinProject({ projectClientId: clientId });

      expect(first.id).toBe(clientId);
      expect(second.id).toBe(clientId);
      expect(raw.rawRows("projects")).toHaveLength(1);
    });
  });
});
