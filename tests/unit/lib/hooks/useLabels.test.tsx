import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAttachTaskLabels, useLabels } from "@/lib/hooks/useLabels";
import { mockStore } from "@/lib/mock/mock-store";

const mockAuthState = vi.hoisted(() => ({ isGuestMode: false }));
const mockAdapter = vi.hoisted(() => ({
  auth: {
    getUserId: vi.fn<() => Promise<string | null>>(),
  },
  tasks: {
    listLabels: vi.fn(),
    createLabel: vi.fn(),
    upsertTaskLabels: vi.fn(),
  },
}));
const mockNotify = vi.hoisted(() => ({
  error: vi.fn(),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => mockAuthState,
}));

vi.mock("@/lib/data", () => ({
  getDataAdapter: () => mockAdapter,
}));

vi.mock("@/lib/notify", () => ({
  notify: mockNotify,
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe("useLabels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockStore.clearData();
    mockAuthState.isGuestMode = false;
    mockAdapter.auth.getUserId.mockResolvedValue("user-123");
    mockAdapter.tasks.listLabels.mockResolvedValue([]);
    mockAdapter.tasks.createLabel.mockImplementation(async (input) => input);
    mockAdapter.tasks.upsertTaskLabels.mockResolvedValue(undefined);
  });

  it("loads labels from adapter in cloud mode", async () => {
    mockAdapter.tasks.listLabels.mockResolvedValue([
      { id: "l1", name: "Work", color: "#D0BCFF" },
      { id: "l2", name: null, unreadable: true },
    ]);

    const { result } = renderHook(() => useLabels(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(2);
    expect(mockAdapter.tasks.listLabels).toHaveBeenCalledOnce();
  });

  it("loads labels from mockStore in guest mode", async () => {
    mockAuthState.isGuestMode = true;
    mockStore.addLabel({ id: "g1", name: "Errands" });

    const { result } = renderHook(() => useLabels(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([
      expect.objectContaining({ id: "g1", name: "Errands", color: "#D0BCFF" }),
    ]);
    expect(mockAdapter.tasks.listLabels).not.toHaveBeenCalled();
  });
});

describe("useAttachTaskLabels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockStore.clearData();
    mockAuthState.isGuestMode = false;
    mockAdapter.auth.getUserId.mockResolvedValue("user-123");
    mockAdapter.tasks.listLabels.mockResolvedValue([]);
    mockAdapter.tasks.createLabel.mockImplementation(async (input) => input);
    mockAdapter.tasks.upsertTaskLabels.mockResolvedValue(undefined);
  });

  it("matches existing labels case-insensitively, guards unreadable null names, and creates missing labels with id, user_id, and #D0BCFF", async () => {
    mockAdapter.tasks.listLabels.mockResolvedValue([
      { id: "existing-1", user_id: "user-123", name: "Urgent", color: "#123" },
      { id: "unreadable-1", user_id: "user-123", name: null, unreadable: true },
    ]);

    const { result } = renderHook(() => useAttachTaskLabels(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({
        taskId: "task-1",
        names: ["urgent", "URGENT", "FollowUp"],
      });
    });

    expect(mockAdapter.auth.getUserId).toHaveBeenCalledOnce();
    expect(mockAdapter.tasks.createLabel).toHaveBeenCalledOnce();
    const createdArg = mockAdapter.tasks.createLabel.mock.calls[0][0];
    expect(createdArg).toEqual({
      id: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      ),
      user_id: "user-123",
      name: "FollowUp",
      color: "#D0BCFF",
    });

    expect(mockAdapter.tasks.upsertTaskLabels).toHaveBeenCalledWith([
      { task_id: "task-1", label_id: "existing-1" },
      { task_id: "task-1", label_id: createdArg.id },
    ]);
    expect(mockNotify.error).not.toHaveBeenCalled();
  });

  it("surfaces a non-blocking toast on network failure without crashing mutate", async () => {
    mockAdapter.tasks.listLabels.mockRejectedValue(new Error("Offline"));

    const { result } = renderHook(() => useAttachTaskLabels(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await expect(
        result.current.mutateAsync({ taskId: "task-1", names: ["work"] }),
      ).rejects.toThrow("Offline");
    });

    expect(mockNotify.error).toHaveBeenCalledWith(
      "Task saved, but labels could not be attached.",
    );
  });

  it("routes content_key_unavailable through handleMutationError", async () => {
    const keyErr = new Error("content_key_unavailable");
    keyErr.name = "ContentKeyUnavailableError";
    Object.assign(keyErr, { code: "content_key_unavailable" });
    mockAdapter.tasks.listLabels.mockRejectedValue(keyErr);

    const { result } = renderHook(() => useAttachTaskLabels(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await expect(
        result.current.mutateAsync({ taskId: "task-1", names: ["work"] }),
      ).rejects.toThrow("content_key_unavailable");
    });

    expect(mockNotify.error).toHaveBeenCalledWith(
      "Content is locked — unlock the app to save changes.",
    );
  });

  it("creates and attaches labels in mockStore in guest mode", async () => {
    mockAuthState.isGuestMode = true;
    mockStore.addLabel({ id: "g-1", name: "Home" });

    const { result } = renderHook(() => useAttachTaskLabels(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({
        taskId: "t-1",
        names: ["home", "Errands"],
      });
    });

    const labels = mockStore.getLabels();
    expect(labels).toHaveLength(2);
    expect(labels[1]).toEqual(
      expect.objectContaining({ name: "Errands", color: "#D0BCFF" }),
    );
    expect(mockStore.getTaskLabels()).toHaveLength(2);
  });
});
