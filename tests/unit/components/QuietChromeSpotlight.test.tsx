import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TaskListView } from "@/components/tasks/TaskListView";
import { HomeClient } from "@/components/home/HomeClient";
import { useUiStore } from "@/lib/store/uiStore";
import type { Task, Project } from "@/lib/types/task";
import type { ProcessedTasks } from "@/lib/hooks/useTaskViewData";

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    useDroppable: () => ({ setNodeRef: vi.fn() }),
  };
});

vi.mock("@dnd-kit/sortable", () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  verticalListSortingStrategy: {},
}));

vi.mock("@/components/tasks/SortableListTaskCard", () => ({
  default: () => <div data-testid="task-card" />,
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    loading: false,
    isGuestMode: true,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useDedicatedCalendarEventsQuery: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useTodayFocusSessions", () => ({
  useTodayFocusSessions: () => ({ data: 0 }),
}));

vi.mock("@/components/tasks/TaskList", () => ({
  default: () => <div data-testid="consolidated-task-list" />,
}));

vi.mock("@/components/tasks/TasksPageHeader", () => ({
  TasksPageHeader: () => <div data-testid="tasks-page-header" />,
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: vi.fn() }),
}));

vi.mock("@/components/home/PwaInstallHint", () => ({
  PwaInstallHint: () => null,
}));

vi.mock("@/components/home/StartHereCard", () => ({
  StartHereCard: () => null,
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

const mockTask: Task = {
  id: "t1",
  user_id: "u1",
  content: "Focus task",
  description: null,
  is_completed: false,
  completed_at: null,
  priority: 1,
  project_id: null,
  day_order: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  due_date: null,
  do_date: null,
  is_evening: false,
  parent_id: null,
  recurrence: null,
  recurring_series_id: null,
  google_event_id: null,
  google_etag: null,
};

const defaultTaskListProps = {
  processedTasks: {
    active: [mockTask],
    evening: [],
    completed: [],
    groups: null,
  } as ProcessedTasks,
  activeTasks: [mockTask],
  eveningTasks: [],
  groupTasks: null,
  handleTaskClick: vi.fn(),
  keyboardSelectedId: null as string | null,
  selectedIds: new Set<string>(),
  isDndActive: false,
  projectsMap: new Map<string, Project>(),
  isDesktop: true,
  triggerHaptic: vi.fn(),
  setActiveTaskId: vi.fn(),
};

describe("QuietChrome and Spotlight", () => {
  beforeEach(() => {
    useUiStore.setState({
      quietChrome: false,
      showDailyBrief: true,
    });
  });

  describe("TaskListView data-spotlight", () => {
    it("does not set data-spotlight when quietChrome is false even if task is focused", () => {
      useUiStore.setState({ quietChrome: false });
      render(
        <TaskListView {...defaultTaskListProps} keyboardSelectedId="t1" />,
      );

      const container = screen.getByTestId("task-list-container");
      expect(container).not.toHaveAttribute("data-spotlight");
    });

    it("does not set data-spotlight when quietChrome is true but no keyboard focus exists", () => {
      useUiStore.setState({ quietChrome: true });
      render(
        <TaskListView {...defaultTaskListProps} keyboardSelectedId={null} />,
      );

      const container = screen.getByTestId("task-list-container");
      expect(container).not.toHaveAttribute("data-spotlight");
    });

    it("sets data-spotlight='active' only when quietChrome is true and a keyboard-focused task exists", () => {
      useUiStore.setState({ quietChrome: true });
      render(
        <TaskListView {...defaultTaskListProps} keyboardSelectedId="t1" />,
      );

      const container = screen.getByTestId("task-list-container");
      expect(container).toHaveAttribute("data-spotlight", "active");
    });
  });

  describe("DailyBriefStrip gating", () => {
    it("renders DailyBriefStrip when showDailyBrief is true and quietChrome is false", () => {
      useUiStore.setState({ showDailyBrief: true, quietChrome: false });
      renderWithQuery(<HomeClient />);

      expect(screen.getByTestId("daily-brief-strip")).toBeInTheDocument();
    });

    it("keeps DailyBriefStrip hidden during quietChrome even if showDailyBrief is true", () => {
      useUiStore.setState({ showDailyBrief: true, quietChrome: true });
      renderWithQuery(<HomeClient />);

      expect(screen.queryByTestId("daily-brief-strip")).not.toBeInTheDocument();
    });
  });
});
