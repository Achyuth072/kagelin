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

const mockAttachTaskLabelsMutate = vi.fn();
vi.mock("@/lib/hooks/useProjects", () => ({
  useProjects: () => ({
    data: [{ id: "proj-work", name: "Work", is_archived: false }],
  }),
}));

vi.mock("@/lib/hooks/useLabels", () => ({
  useLabels: () => ({ data: [] }),
  useAttachTaskLabels: () => ({ mutate: mockAttachTaskLabelsMutate }),
}));

vi.mock("@/lib/hooks/useTasks", () => ({
  useTasks: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useHabits", () => ({
  useHabits: () => ({ data: [] }),
}));

const mockCreateEventMutate = vi.fn();
const mockCreateHabitMutate = vi.fn();
vi.mock("@/lib/hooks/useCalendarEventsList", () => ({
  useCalendarEventsList: () => [],
}));

vi.mock("@/lib/hooks/useCalendarEventMutations", () => ({
  useCreateCalendarEvent: () => ({ mutate: mockCreateEventMutate }),
}));

vi.mock("@/lib/hooks/useHabitMutations", () => ({
  useCreateHabit: () => ({ mutate: mockCreateHabitMutate }),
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
    expect(payloads[1]).toEqual(
      expect.objectContaining({
        content: "Review PR",
        _clientId: expect.any(String),
      }),
    );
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

  it("parses full NLP tokens on single > quick capture and attaches labels via _clientId", () => {
    const handleOpenChange = vi.fn();
    render(<CommandMenu open={true} onOpenChange={handleOpenChange} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, {
      target: { value: "> Ship spec #work @urgent p1 30m weekly" },
    });

    const createItem = screen.getByText("Create task:").closest("[cmdk-item]");
    expect(createItem).toBeTruthy();
    fireEvent.click(createItem!);

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "Ship spec",
        project_id: "proj-work",
        priority: 1,
        description: "⏱ Est: 30m",
        recurrence: { freq: "WEEKLY", interval: 1, mode: "flexible" },
        _clientId: expect.any(String),
      }),
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    expect(mockAttachTaskLabelsMutate).not.toHaveBeenCalled();
    const clientId = mockCreateTaskMutate.mock.calls[0][0]._clientId;
    mockCreateTaskMutate.mock.calls[0][1].onSuccess();
    expect(mockAttachTaskLabelsMutate).toHaveBeenCalledWith({
      taskId: clientId,
      names: ["urgent"],
    });
  });

  it("shows muted hint for unmatched #project in > capture and keeps it literal", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> Plan launch #newproj" } });

    expect(screen.getByText("#newproj — stays in title")).toBeInTheDocument();

    const createItem = screen.getByText("Create task:").closest("[cmdk-item]");
    fireEvent.click(createItem!);

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        content: "Plan launch #newproj",
      }),
    );
    expect(mockCreateTaskMutate.mock.calls[0][0].project_id).toBeUndefined();
  });

  it("pre-generates _clientId per bulk-paste row and attaches @labels cleanly", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "> " } });

    pasteText(input, "- Write tests @qa p2\n- Deploy #work 45m @ops");

    const createBulk = screen
      .getByText("Create 2 tasks")
      .closest("[cmdk-item]");
    fireEvent.click(createBulk!);

    const payloads = mockCreateTasksMutate.mock.calls[0][0];
    expect(payloads).toHaveLength(2);
    expect(payloads[0]).toEqual(
      expect.objectContaining({
        content: "Write tests",
        priority: 2,
        _clientId: expect.any(String),
      }),
    );
    expect(payloads[1]).toEqual(
      expect.objectContaining({
        content: "Deploy",
        project_id: "proj-work",
        description: "⏱ Est: 45m",
        _clientId: expect.any(String),
      }),
    );
    expect(mockAttachTaskLabelsMutate).not.toHaveBeenCalled();
    mockCreateTasksMutate.mock.calls[0][1].onSuccess();
    expect(mockAttachTaskLabelsMutate).toHaveBeenCalledWith({
      taskId: payloads[0]._clientId,
      names: ["qa"],
    });
    expect(mockAttachTaskLabelsMutate).toHaveBeenCalledWith({
      taskId: payloads[1]._clientId,
      names: ["ops"],
    });
  });

  it("routes >e and >event with trailing space to event quick-capture with live chips", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: ">e Sync weekly 2-4pm" } });

    expect(screen.getByText("Create event:")).toBeInTheDocument();
    expect(
      screen.getByText("Repeats: Weekly · rule saved"),
    ).toBeInTheDocument();

    const item = screen.getByText("Create event:").closest("[cmdk-item]");
    fireEvent.click(item!);

    expect(mockCreateEventMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Sync",
        recurrence_rule: "RRULE:FREQ=WEEKLY",
        all_day: false,
      }),
    );
  });

  it("applies standalone duration in >e quick capture when no explicit date/time is given", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: ">e Standup for 45m" } });

    const item = screen.getByText("Create event:").closest("[cmdk-item]");
    fireEvent.click(item!);

    const payload = mockCreateEventMutate.mock.calls[0][0];
    expect(payload.title).toBe("Standup");
    const durationMs =
      new Date(payload.end_time).getTime() -
      new Date(payload.start_time).getTime();
    expect(durationMs).toBe(45 * 60_000);
  });

  it("keeps >email client, >evaluate options, and >homework as task quick-capture", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);
    const input = screen.getByPlaceholderText(/Type a command/i);

    for (const value of [">email client", ">evaluate options", ">homework"]) {
      fireEvent.change(input, { target: { value } });
      expect(screen.getByText("Create task:")).toBeInTheDocument();
      expect(screen.queryByText("Create event:")).not.toBeInTheDocument();
    }
  });

  it("skips checklist bulk paste when in >e event capture mode", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: ">e " } });

    pasteText(input, "- Event one\n- Event two");

    expect(screen.queryByText("Create 2 tasks")).not.toBeInTheDocument();
    expect(mockCreateTasksMutate).not.toHaveBeenCalled();
  });

  it("keeps e: strictly as a search filter without fallback create", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "e:standup" } });

    expect(screen.queryByText(/Create task:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Create event:/i)).not.toBeInTheDocument();
  });

  it("parses and creates habits via >h and >habit quick capture", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, {
      target: { value: ">h Read 20m daily at 8am" },
    });

    expect(screen.getByText("Target: 20 min")).toBeInTheDocument();
    expect(screen.getByText("Freq: Daily")).toBeInTheDocument();
    expect(screen.getByText("Remind: 8:00 AM")).toBeInTheDocument();

    const item = screen.getByText("Create habit:").closest("[cmdk-item]");
    fireEvent.click(item!);

    expect(mockCreateHabitMutate).toHaveBeenCalledWith({
      name: "Read",
      habit_type: "measurable",
      frequency_count: 1,
      frequency_period: "day",
      target_type: "at_least",
      target_value: 20,
      unit: "min",
      reminder_time: "08:00",
      allow_focus_timer: true,
    });
  });

  it("keeps h: strictly as a search filter and >homework as task quick-capture", () => {
    render(<CommandMenu open={true} onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "h:meditate" } });

    expect(screen.queryByText(/Create task:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Create habit:/i)).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: ">homework" } });
    expect(screen.getByText("Create task:")).toBeInTheDocument();
    expect(screen.queryByText("Create habit:")).not.toBeInTheDocument();
  });
});
