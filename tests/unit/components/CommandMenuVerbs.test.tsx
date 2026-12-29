import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { CommandMenu } from "@/components/command-menu";

const mockRouterPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const mockCreateTaskMutate = vi.fn();
const mockToggleTaskMutate = vi.fn();
const mockUpdateTaskMutate = vi.fn();
const mockDeleteTaskMutate = vi.fn();

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTask: () => ({ mutate: mockCreateTaskMutate }),
  useCreateTasks: () => ({ mutate: vi.fn() }),
  useToggleTask: () => ({ mutate: mockToggleTaskMutate }),
  useUpdateTask: () => ({ mutate: mockUpdateTaskMutate }),
  useDeleteTask: () => ({ mutate: mockDeleteTaskMutate }),
}));

const mockTasks = [
  {
    id: "task-1",
    content: "Ship release",
    is_completed: false,
    user_id: "user-1",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: mockTasks }),
}));

vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useLabels", () => ({
  useLabels: () => ({ data: [] }),
  useAttachTaskLabels: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useCalendarEventsList: () => [],
}));

vi.mock("@/lib/hooks/useCalendarEventMutations", () => ({
  useCreateCalendarEvent: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useCreateHabit: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/lib/hooks/useAddMeetKagelin", () => ({
  useAddMeetKagelin: () => ({ addAndOpen: vi.fn() }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    signOut: vi.fn(),
    isGuestMode: false,
  }),
}));

vi.mock("@/components/TaskActionsProvider", () => ({
  useTaskActions: () => ({ openAddTask: vi.fn() }),
}));

vi.mock("@/components/ProjectActionsProvider", () => ({
  useProjectActions: () => ({ openCreateProject: vi.fn() }),
}));

vi.mock("@/components/habits/HabitActionsProvider", () => ({
  useHabitActions: () => ({ openAddHabit: vi.fn(), openEditHabit: vi.fn() }),
}));

vi.mock("@/components/CompletedTasksProvider", () => ({
  useCompletedTasks: () => ({ openSheet: vi.fn() }),
}));

vi.mock("@/components/ui/sidebar", () => ({
  useSidebar: () => ({ toggleSidebar: vi.fn() }),
}));

vi.mock("@/lib/calendar/store", () => ({
  useCalendarStore: () => ({ openCreateEvent: vi.fn(), setDate: vi.fn() }),
}));

// Mock ResizeObserver for cmdk
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView = function () {};
window.HTMLElement.prototype.releasePointerCapture = function () {};
window.HTMLElement.prototype.hasPointerCapture = () => false;

describe("CommandMenuVerbs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Typing > Ship release tomorrow at 4pm displays live NLP chip and creates task on select", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, {
      target: { value: "> Ship release tomorrow at 4pm" },
    });

    // Verify live NLP chip display
    expect(screen.getByText(/Do: Tomorrow 4:00 PM/i)).toBeInTheDocument();
    expect(screen.getByText("Create task:")).toBeInTheDocument();
    expect(screen.getByText("Ship release")).toBeInTheDocument();

    // Select the quick capture item to trigger creation
    const quickCaptureItem = screen
      .getByText("Create task:")
      .closest("[cmdk-item]")!;
    fireEvent.click(quickCaptureItem);

    // Verify task creation
    expect(mockCreateTaskMutate).toHaveBeenCalledTimes(1);
    const payload = mockCreateTaskMutate.mock.calls[0][0];
    expect(payload.content).toBe("Ship release");
    expect(payload.do_date).toBeDefined();
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });

  it("Pressing ArrowRight on a highlighted task switches into Task Actions view, and Escape returns to search without closing the dialog", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "Ship" } });

    // The task item should be rendered
    const taskItem = screen.getByText("Ship release").closest("[cmdk-item]");
    expect(taskItem).toBeInTheDocument();

    // Ensure item has selection state
    taskItem?.setAttribute("aria-selected", "true");

    // Press ArrowRight
    fireEvent.keyDown(input, { key: "ArrowRight" });

    // Verify Task Actions view is rendered with required action items
    expect(screen.getByText("Task Actions")).toBeInTheDocument();
    expect(screen.getByText("Mark done")).toBeInTheDocument();
    expect(screen.getByText("Move to Today")).toBeInTheDocument();
    expect(screen.getByText("Move to Tomorrow")).toBeInTheDocument();
    expect(screen.getByText("Start Focus session")).toBeInTheDocument();
    expect(screen.getByText("Delete task")).toBeInTheDocument();

    // Press Escape
    const actionsInput = screen.getByPlaceholderText("Filter task actions...");
    fireEvent.keyDown(actionsInput, { key: "Escape" });

    // Verify we returned to the search view without closing the dialog
    expect(screen.queryByText("Task Actions")).not.toBeInTheDocument();
    expect(handleOpenChange).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText(/Type a command/i)).toBeInTheDocument();
  });

  it("Log a Win action captures a completed task for today and closes the menu", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const logWinItem = screen.getByText("Log a Win").closest("[cmdk-item]")!;
    fireEvent.click(logWinItem);

    const winInput = screen.getByPlaceholderText("What did you finish today?");
    fireEvent.change(winInput, { target: { value: "Reviewed PR" } });

    const submitItem = screen.getByText(/Log win:/i).closest("[cmdk-item]")!;
    fireEvent.click(submitItem);

    expect(mockCreateTaskMutate).toHaveBeenCalledTimes(1);
    const payload = mockCreateTaskMutate.mock.calls[0][0];
    expect(payload.content).toBe("Reviewed PR");
    expect(payload.is_completed).toBe(true);
    expect(payload.do_date).toBeDefined();
    expect(payload.completed_at).toBeTruthy();
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });
});
