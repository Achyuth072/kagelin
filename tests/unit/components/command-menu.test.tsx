import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { CommandMenu } from "@/components/command-menu";
import { notify } from "@/lib/notify";

const mockRouterPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const mockCreateTaskMutate = vi.fn();
const mockCreateTasksMutate = vi.fn();
const mockToggleTaskMutate = vi.fn();
const mockUpdateTaskMutate = vi.fn();
const mockDeleteTaskMutate = vi.fn();

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTask: () => ({ mutate: mockCreateTaskMutate }),
  useCreateTasks: () => ({ mutate: mockCreateTasksMutate }),
  useToggleTask: () => ({ mutate: mockToggleTaskMutate }),
  useUpdateTask: () => ({ mutate: mockUpdateTaskMutate }),
  useDeleteTask: () => ({ mutate: mockDeleteTaskMutate }),
}));

vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useCalendarEventsList: () => [],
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

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView = function () {};
window.HTMLElement.prototype.releasePointerCapture = function () {};
window.HTMLElement.prototype.hasPointerCapture = () => false;

function pasteText(element: HTMLElement, text: string) {
  return fireEvent.paste(element, {
    clipboardData: {
      getData: (type: string) => (type === "text/plain" ? text : ""),
    },
  });
}

describe("CommandMenu multi-line quick-capture paste", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stages a bulk preview with per-line NLP chips when pasting >=2 lines in > mode", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> " } });

    const pasted = pasteText(
      input,
      "- Buy milk tomorrow at 4pm\n- Send report\n- [ ] Call Alex",
    );

    // Default paste is prevented to avoid raw newline collapse
    expect(pasted).toBe(false);
    expect(screen.getByText("Create 3 tasks")).toBeInTheDocument();
    expect(screen.getByText("Buy milk")).toBeInTheDocument();
    expect(screen.getByText(/Do: Tomorrow 4:00 PM/i)).toBeInTheDocument();
    expect(screen.getByText("Send report")).toBeInTheDocument();
    expect(screen.getByText("Call Alex")).toBeInTheDocument();
  });

  it("commits all staged tasks via useCreateTasks on Enter and shows a single summary toast", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> " } });

    pasteText(input, "1. Draft spec tomorrow\n2. Review PR");

    expect(screen.getByText("Create 2 tasks")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockCreateTasksMutate).toHaveBeenCalledTimes(1);
    const payloads = mockCreateTasksMutate.mock.calls[0][0];
    expect(payloads).toHaveLength(2);
    expect(payloads[0].content).toBe("Draft spec");
    expect(payloads[0].do_date).toBeTruthy();
    expect(payloads[1]).toEqual({ content: "Review PR" });
    expect(notify.success).toHaveBeenCalledWith("Created 2 tasks");
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });

  it("discards staged items on Esc without creating any tasks", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> " } });

    pasteText(input, "- First task\n- Second task");
    expect(screen.getByText("Create 2 tasks")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Escape" });

    expect(screen.queryByText("Create 2 tasks")).not.toBeInTheDocument();
    expect(mockCreateTasksMutate).not.toHaveBeenCalled();
    expect(mockCreateTaskMutate).not.toHaveBeenCalled();
  });

  it("discards staged items when editing away from > mode", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> " } });

    pasteText(input, "- First task\n- Second task");
    expect(screen.getByText("Create 2 tasks")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "search term" } });

    expect(screen.queryByText("Create 2 tasks")).not.toBeInTheDocument();
    expect(mockCreateTasksMutate).not.toHaveBeenCalled();
  });

  it("caps at 50 items and shows truncation toast when >50 lines are pasted", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> " } });

    const lines = Array.from({ length: 55 }, (_, i) => `Task ${i + 1}`).join(
      "\n",
    );
    pasteText(input, lines);

    expect(screen.getByText("Create 50 tasks")).toBeInTheDocument();

    const item = screen.getByText("Create 50 tasks").closest("[cmdk-item]");
    expect(item).toBeTruthy();
    fireEvent.click(item!);

    expect(mockCreateTasksMutate).toHaveBeenCalledTimes(1);
    expect(mockCreateTasksMutate.mock.calls[0][0]).toHaveLength(50);
    expect(notify.success).toHaveBeenCalledWith(
      "Created first 50 tasks (limit reached)",
    );
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });

  it("keeps existing behavior for single-line paste in > mode and multi-line paste outside > mode", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);

    // Multi-line paste outside > mode should NOT be prevented or staged
    const outsidePasted = pasteText(input, "Line one\nLine two");
    expect(outsidePasted).toBe(true);
    expect(screen.queryByText("Create 2 tasks")).not.toBeInTheDocument();

    // Single-line paste inside > mode should NOT be prevented or staged
    fireEvent.change(input, { target: { value: "> " } });
    const singlePasted = pasteText(input, "Single task line");
    expect(singlePasted).toBe(true);
    expect(screen.queryByText("Create 1 tasks")).not.toBeInTheDocument();
  });
});
