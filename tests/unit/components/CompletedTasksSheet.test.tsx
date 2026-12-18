import { render, screen, fireEvent } from "@testing-library/react";
import { CompletedTasksSheet } from "@/components/tasks/CompletedTasksSheet";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import React from "react";
import { format } from "date-fns";
import { vi, describe, it, expect, beforeEach } from "vitest";

// Mock react-virtuoso
vi.mock("react-virtuoso", () => ({
  Virtuoso: ({
    data,
    itemContent,
  }: {
    data: Array<{ id?: string }>;
    itemContent: (index: number, item: unknown) => React.ReactNode;
  }) => (
    <div>
      {data.map((item, index) => (
        <div key={item.id ?? index}>{itemContent(index, item)}</div>
      ))}
    </div>
  ),
}));

// Mock Supabase
vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
    })),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  })),
}));

// Mock hooks that might cause issues
vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: vi.fn((query: string) => !query.includes("max-width")), // Desktop mode
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: vi.fn(() => ({ trigger: vi.fn() })),
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
    },
  },
});

const Wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>{children}</AuthProvider>
  </QueryClientProvider>
);

describe("CompletedTasksSheet (Logbook)", () => {
  beforeEach(() => {
    queryClient.clear();
    mockStore.clearData();
    localStorage.setItem("kanso_guest_mode", "true");
  });

  it("should NOT show tasks completed today", async () => {
    // Given: A task completed today and a task completed yesterday
    const now = new Date();
    const todayStr = now.toISOString();
    const yesterdayStr = new Date(now.getTime() - 86400000).toISOString();

    mockStore.addTask({
      id: "completed-today",
      content: "Completed Today Task",
      is_completed: true,
      completed_at: todayStr,
    });
    mockStore.addTask({
      id: "completed-yesterday",
      content: "Completed Yesterday Task",
      is_completed: true,
      completed_at: yesterdayStr,
    });

    // When: Logbook is opened
    render(
      <Wrapper>
        <CompletedTasksSheet open={true} onOpenChange={() => {}} />
      </Wrapper>,
    );

    // Then: It should show the yesterday task but NOT the today task
    // Wait for the query to finish
    const yesterdayTask = await screen.findByText("Completed Yesterday Task");
    expect(yesterdayTask).toBeDefined();

    // The today task should be filtered out
    const todayTask = screen.queryByText("Completed Today Task");
    expect(todayTask).toBeNull();
  });

  it("keeps tasks older than 30 days behind Show older, with their date", async () => {
    const daysAgo = (n: number) =>
      new Date(Date.now() - n * 86400000).toISOString();
    mockStore.addTask({
      id: "recent",
      content: "Recent Task",
      is_completed: true,
      completed_at: daysAgo(10),
    });
    mockStore.addTask({
      id: "old",
      content: "Old Task",
      is_completed: true,
      completed_at: daysAgo(90),
    });

    render(
      <Wrapper>
        <CompletedTasksSheet open={true} onOpenChange={() => {}} />
      </Wrapper>,
    );

    await screen.findByText("Recent Task");
    expect(screen.queryByText("Old Task")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show older (1)" }));

    expect(await screen.findByText("Old Task")).toBeDefined();
    expect(
      screen.getByText(new RegExp(format(new Date(daysAgo(90)), "MMM d"))),
    ).toBeDefined();
  });

  it("uncompleting a task in Logbook clears completed_at and does not add a do_date", async () => {
    const yesterdayStr = new Date(Date.now() - 86400000).toISOString();
    mockStore.addTask({
      id: "logbook-uncomplete-1",
      content: "Finished yesterday without dates",
      is_completed: true,
      completed_at: yesterdayStr,
      do_date: null,
      due_date: null,
    });

    render(
      <Wrapper>
        <CompletedTasksSheet open={true} onOpenChange={() => {}} />
      </Wrapper>,
    );

    await screen.findByText("Finished yesterday without dates");
    fireEvent.click(
      screen.getByRole("button", { name: "Mark task incomplete" }),
    );

    await vi.waitFor(() => {
      const updated = mockStore.getTask("logbook-uncomplete-1");
      expect(updated?.is_completed).toBe(false);
      expect(updated?.completed_at).toBeNull();
      expect(updated?.do_date).toBeNull();
      expect(updated?.due_date).toBeNull();
    });
  });
});
