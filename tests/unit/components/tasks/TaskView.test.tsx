import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { TaskView } from "@/components/tasks/TaskView";
import { TaskEditorContext } from "@/components/tasks/TaskEditorProvider";
import type { Task } from "@/lib/types/task";
import type { TaskEditorState, TaskFormValues } from "@/lib/types/task-view";
import type { UseFormReturn } from "react-hook-form";

const { mockCreateTasksMutate, mockCreateProjectMutateAsync, mockNotify } =
  vi.hoisted(() => ({
    mockCreateTasksMutate: vi.fn(),
    mockCreateProjectMutateAsync: vi.fn(),
    mockNotify: vi.fn(),
  }));

vi.mock("@/lib/notify", () => ({
  notify: Object.assign((...args: unknown[]) => mockNotify(...args), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
    promise: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTasks: () => ({ mutate: mockCreateTasksMutate }),
}));

vi.mock("@/lib/hooks/useProjectMutations", () => ({
  useCreateProject: () => ({
    mutateAsync: mockCreateProjectMutateAsync,
    isPending: false,
  }),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useSubtasks", () => ({
  useSubtasks: vi.fn(() => ({ data: [], isLoading: false })),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: vi.fn().mockReturnValue(false),
}));

vi.mock("@/components/tasks/shared/TaskDatePicker", () => ({
  TaskDatePicker: () => <div data-testid="date-picker" />,
}));

vi.mock("@/components/tasks/shared/TaskPrioritySelect", () => ({
  TaskPrioritySelect: () => <div data-testid="priority-select" />,
}));

vi.mock("@/components/tasks/TaskSheet/RecurrencePicker", () => ({
  default: ({
    value,
    isMobile,
  }: {
    value?: { freq?: string } | null;
    isMobile?: boolean;
  }) => (
    <div
      data-testid="recurrence-picker"
      data-recurrence={value?.freq ?? "none"}
      data-mobile={String(isMobile)}
    />
  ),
}));

vi.mock("@/components/tasks/SubtaskList", () => ({
  default: ({
    taskId,
    projectId,
    onCollapse,
  }: {
    taskId?: string;
    projectId?: string | null;
    onCollapse?: () => void;
  }) => (
    <div
      data-testid="subtask-list"
      data-task-id={taskId ?? ""}
      data-project-id={projectId ?? ""}
    >
      <button data-testid="subtask-collapse-btn" onClick={onCollapse}>
        Collapse
      </button>
    </div>
  ),
}));

const baseTask: Task = {
  id: "task-1",
  content: "Test Task",
  description: "Existing notes",
  priority: 4,
  is_completed: false,
  created_at: new Date().toISOString(),
  user_id: "user-1",
  project_id: "project-1",
} as Task;

function createMockEditorState(
  overrides: Partial<TaskEditorState> = {},
): TaskEditorState {
  return {
    task: null,
    mode: "create",
    form: {
      formState: { errors: {} },
    } as unknown as UseFormReturn<TaskFormValues>,
    content: "Test task",
    setContent: vi.fn(),
    description: "",
    setDescription: vi.fn(),
    dueDate: undefined,
    setDueDate: vi.fn(),
    doDate: undefined,
    setDoDate: vi.fn(),
    isEvening: false,
    setIsEvening: vi.fn(),
    priority: 4,
    setPriority: vi.fn(),
    recurrence: null,
    setRecurrence: vi.fn(),
    reminderDays: 127,
    setReminderDays: vi.fn(),
    selectedProjectId: null,
    setSelectedProjectId: vi.fn(),
    datePickerOpen: false,
    setDatePickerOpen: vi.fn(),
    doDatePickerOpen: false,
    setDoDatePickerOpen: vi.fn(),
    showSubtasks: false,
    setShowSubtasks: vi.fn(),
    draftSubtasks: [],
    setDraftSubtasks: vi.fn(),
    pendingStep: "",
    setPendingStep: vi.fn(),
    inboxProjectId: "inbox-id",
    projects: [],
    isMobile: false,
    autoFocusTitle: false,
    isPending: false,
    hasContent: true,
    errors: {},
    nlpDraft: null,
    dismissedTokenKeys: [],
    dismissToken: vi.fn(),
    onSubmit: vi.fn(),
    onKeyDown: vi.fn(),
    showDeleteDialog: false,
    setShowDeleteDialog: vi.fn(),
    onDeleteRequest: vi.fn(),
    onConfirmDelete: vi.fn(),
    deleteTitle: "Delete Task",
    deleteDescription: "Delete description",
    ...overrides,
  };
}

function renderTaskView(
  overrides: Partial<TaskEditorState> = {},
  layout?: "sheet" | "panel",
) {
  const state = createMockEditorState(overrides);
  const result = render(
    <TaskEditorContext.Provider value={state}>
      <TaskView layout={layout} />
    </TaskEditorContext.Provider>,
  );
  return { ...result, state };
}

describe("TaskView - create mode", () => {
  it("renders a create (Send) button and no delete button", () => {
    renderTaskView({ mode: "create" });

    expect(
      screen.getByRole("button", { name: /create task/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /delete task/i })).toBeNull();
  });

  it("passes an empty taskId and the inbox project to SubtaskList", () => {
    renderTaskView({ mode: "create", showSubtasks: true });

    const subtaskList = screen.getByTestId("subtask-list");
    expect(subtaskList.dataset.taskId).toBe("");
    expect(subtaskList.dataset.projectId).toBe("inbox-id");
  });

  it("renders the notes textarea in create mode and syncs edits", () => {
    const setDescription = vi.fn();
    renderTaskView({ mode: "create", setDescription });

    const textarea = screen.getByPlaceholderText("Add notes");
    expect(textarea).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "New note" } });
    expect(setDescription).toHaveBeenCalledWith("New note");
  });

  it("pressing bare Enter in the title textarea submits the task immediately", () => {
    const onSubmit = vi.fn();
    renderTaskView({ mode: "create", onSubmit });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    fireEvent.keyDown(titleInput, { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("pressing Ctrl+Enter or Cmd+Enter in the title textarea submits the task", () => {
    const onSubmit = vi.fn();
    renderTaskView({ mode: "create", onSubmit });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    fireEvent.keyDown(titleInput, { key: "Enter", metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(titleInput, { key: "Enter", ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("does not let a title Enter reach the surrounding sheet, which submits on Cmd+Enter too", () => {
    const onSubmit = vi.fn();
    const containerKeyDown = vi.fn();
    const state = createMockEditorState({ mode: "create", onSubmit });

    render(
      <div onKeyDown={containerKeyDown}>
        <TaskEditorContext.Provider value={state}>
          <TaskView />
        </TaskEditorContext.Provider>
      </div>,
    );

    const titleInput = screen.getByPlaceholderText("What needs to be done?");

    fireEvent.keyDown(titleInput, { key: "Enter", metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(containerKeyDown).not.toHaveBeenCalled();

    fireEvent.keyDown(titleInput, { key: "Enter" });
    expect(containerKeyDown).not.toHaveBeenCalled();
  });

  it("replaces newlines with spaces when text with newlines is pasted into title", () => {
    const setContent = vi.fn();
    renderTaskView({ mode: "create", content: "", setContent });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    fireEvent.paste(titleInput, {
      clipboardData: { getData: () => "Line 1\nLine 2\r\nLine 3" },
    });

    expect(setContent).toHaveBeenCalledWith("Line 1 Line 2 Line 3");
  });

  it("prevents default on Shift+Enter in title and submits with keepOpen in creation mode", () => {
    const onSubmit = vi.fn();
    renderTaskView({ mode: "create", onSubmit, hasContent: true });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    const notPrevented = fireEvent.keyDown(titleInput, {
      key: "Enter",
      shiftKey: true,
    });

    expect(notPrevented).toBe(false);
    expect(onSubmit).toHaveBeenCalledWith({ keepOpen: true });
  });
});

describe("TaskView - edit mode", () => {
  const baseEditOverrides = {
    mode: "edit" as const,
    task: baseTask,
    description: "Existing notes",
  };

  it("renders Save and Delete buttons", () => {
    renderTaskView(baseEditOverrides);

    expect(
      screen.getByRole("button", { name: /save changes/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /delete task/i }),
    ).toBeInTheDocument();
  });

  it("passes the initial task's id and project to SubtaskList", () => {
    renderTaskView({ ...baseEditOverrides, showSubtasks: true });

    const subtaskList = screen.getByTestId("subtask-list");
    expect(subtaskList.dataset.taskId).toBe("task-1");
    expect(subtaskList.dataset.projectId).toBe("project-1");
  });

  it("calls onDelete when the delete button is clicked", () => {
    const onDeleteRequest = vi.fn();
    renderTaskView({ ...baseEditOverrides, onDeleteRequest });

    fireEvent.click(screen.getByRole("button", { name: /delete task/i }));
    expect(onDeleteRequest).toHaveBeenCalled();
  });

  it("renders the notes row and syncs edits back", () => {
    const setDescription = vi.fn();
    renderTaskView({ ...baseEditOverrides, setDescription });

    fireEvent.click(screen.getByRole("button", { name: /notes/i }));

    const textarea = screen.getByRole("textbox", { name: /notes/i });
    expect(textarea).toHaveValue("Existing notes");

    fireEvent.change(textarea, { target: { value: "Updated notes" } });
    expect(setDescription).toHaveBeenCalledWith("Updated notes");
  });

  it("pressing bare Enter in the title submits the form in edit mode too", () => {
    const onSubmit = vi.fn();
    renderTaskView({ ...baseEditOverrides, onSubmit });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    fireEvent.keyDown(titleInput, { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("pressing Cmd+Enter or Ctrl+Enter in edit mode title submits the form", () => {
    const onSubmit = vi.fn();
    renderTaskView({ ...baseEditOverrides, onSubmit });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    fireEvent.keyDown(titleInput, { key: "Enter", metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(titleInput, { key: "Enter", ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("collapses subtasks and focuses title textarea when onCollapse is triggered", () => {
    const setShowSubtasks = vi.fn();
    renderTaskView({
      ...baseEditOverrides,
      showSubtasks: true,
      setShowSubtasks,
    });

    const titleInput = screen.getByPlaceholderText("What needs to be done?");
    const collapseBtn = screen.getByTestId("subtask-collapse-btn");

    fireEvent.click(collapseBtn);
    expect(setShowSubtasks).toHaveBeenCalledWith(false);
    expect(document.activeElement).toBe(titleInput);
  });

  it("forwards recurrence and isMobile props to RecurrencePicker in edit mode", () => {
    renderTaskView({
      ...baseEditOverrides,
      recurrence: { freq: "WEEKLY", interval: 1 },
      isMobile: true,
    });

    const picker = screen.getByTestId("recurrence-picker");
    expect(picker.getAttribute("data-recurrence")).toBe("WEEKLY");
    expect(picker.getAttribute("data-mobile")).toBe("true");
  });
});

describe("TaskView - normalized form patterns & surface parity", () => {
  it("renders monospace tracking badge with task id or TASK-NEW", () => {
    const { unmount } = renderTaskView({ mode: "create" });
    const createBadge = screen.getByTestId("task-header-badge");
    expect(createBadge).toHaveTextContent("TASK-NEW");
    expect(createBadge).toHaveClass(
      "font-mono",
      "uppercase",
      "text-brand-text",
    );
    unmount();

    renderTaskView({
      mode: "edit",
      task: { ...baseTask, id: "task-102" } as Task,
    });
    const editBadge = screen.getByTestId("task-header-badge");
    expect(editBadge).toHaveTextContent("TASK-102");
    expect(editBadge).toHaveClass("font-mono", "uppercase", "text-brand-text");
  });

  it("renders unboxed standalone native input with border-b border-border", () => {
    renderTaskView({ mode: "create" });
    const input = screen.getByLabelText("Task content");
    expect(input.tagName).toBe("INPUT");
    expect(input).toHaveClass("border-b", "border-border", "bg-transparent");
  });

  it("renders single-line property strip with priority segmented toggle and updates state", () => {
    const setPriority = vi.fn();
    renderTaskView({ mode: "edit", priority: 4, setPriority });

    const propertyStrip = screen.getByTestId("property-strip");
    expect(propertyStrip).toBeInTheDocument();

    const priorityChip = screen.getByRole("button", { name: "Priority P4" });
    expect(priorityChip).toBeInTheDocument();
    fireEvent.click(priorityChip);

    const p2Btn = screen.getByRole("radio", { name: "Priority P2" });
    expect(p2Btn).toHaveAttribute("aria-checked", "false");

    fireEvent.click(p2Btn);
    expect(setPriority).toHaveBeenCalledWith(2);
  });

  it("renders steps counter and toggles showSubtasks on click", () => {
    const setShowSubtasks = vi.fn();
    renderTaskView({
      mode: "create",
      draftSubtasks: ["Step A", "Step B"],
      showSubtasks: false,
      setShowSubtasks,
    });

    const stepsBtn = screen.getByRole("button", { name: /steps \(0\/2\)/i });
    expect(stepsBtn).toBeInTheDocument();

    fireEvent.click(stepsBtn);
    expect(setShowSubtasks).toHaveBeenCalledWith(true);
  });

  it("renders anchored footer with project selector and square action CTAs", () => {
    const projects = [
      {
        id: "proj-1",
        name: "Design System",
        color: "#6366f1",
        is_inbox: false,
        is_archived: false,
        created_at: "",
        updated_at: "",
        user_id: "user-1",
        view_style: "list" as const,
      },
    ];
    renderTaskView({
      mode: "edit",
      selectedProjectId: "proj-1",
      projects,
      hasContent: true,
      task: baseTask,
    });

    const projectTrigger = screen.getByRole("combobox");
    expect(projectTrigger).toHaveClass("max-w-[180px]", "rounded-lg");
    expect(projectTrigger.querySelector(".lucide-folder")).toBeNull();
    // Only one color indicator dot (from SelectValue), not duplicate dots
    expect(projectTrigger.querySelectorAll(".rounded-full")).toHaveLength(1);

    const deleteBtn = screen.getByRole("button", { name: /delete task/i });
    expect(deleteBtn).toHaveClass("h-9", "w-9");

    const saveBtn = screen.getByRole("button", { name: /save changes/i });
    expect(saveBtn).toHaveClass("h-9", "w-9", "bg-brand");
  });

  it("renders project selector for inbox without duplicate folder icons or dots", () => {
    renderTaskView({
      mode: "create",
      selectedProjectId: null,
      hasContent: false,
    });

    const projectTrigger = screen.getByRole("combobox");
    expect(projectTrigger.querySelector(".lucide-folder")).toBeNull();
    expect(projectTrigger.querySelectorAll(".rounded-full")).toHaveLength(0);
    expect(projectTrigger.querySelector(".lucide-inbox")).toBeInTheDocument();
  });

  it("renders with panel layout without error", () => {
    const { container } = renderTaskView(
      { mode: "edit", task: baseTask },
      "panel",
    );
    expect(container.firstChild).toHaveClass("bg-card");
  });

  it("renders notification days chip in row 1 alongside do and due dates", () => {
    const setReminderDays = vi.fn();
    renderTaskView({
      reminderDays: 127,
      setReminderDays,
    });

    const reminderChip = screen.getByRole("button", {
      name: /notification days: every day/i,
    });
    expect(reminderChip).toBeInTheDocument();

    const datePickers = screen.getAllByTestId("date-picker");
    expect(datePickers).toHaveLength(2);

    // Both date pickers and reminder chip share the same parent row container
    expect(reminderChip.parentElement).toBe(datePickers[0].parentElement);
    expect(reminderChip.parentElement).toBe(datePickers[1].parentElement);

    fireEvent.click(reminderChip);
    expect(screen.getByText(/allowed notification days/i)).toBeInTheDocument();

    const sundayBtn = screen.getByRole("button", { name: "Sunday" });
    expect(sundayBtn).toBeInTheDocument();
    expect(sundayBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(sundayBtn);
    // 127 & ~1 = 126
    expect(setReminderDays).toHaveBeenCalledWith(126);
  });

  it("renders notification chip as icon-only on mobile while preserving accessible label", () => {
    renderTaskView({
      reminderDays: 127,
      isMobile: true,
    });

    const reminderChip = screen.getByRole("button", {
      name: /notification days: every day/i,
    });
    expect(reminderChip).toBeInTheDocument();
    // On mobile, the visible text label "Alerts:" is omitted so only the bell icon is displayed
    expect(screen.queryByText(/alerts:/i)).not.toBeInTheDocument();
  });

  it("renders live NLP date chip when active in creation mode and handles dismissal", () => {
    const dismissToken = vi.fn();
    renderTaskView({
      mode: "create",
      nlpDraft: {
        cleanedTitle: "Call dentist",
        tokens: [
          {
            key: "date:tomorrow",
            kind: "date",
            label: "Do: Tomorrow",
            matchedText: "tomorrow",
            start: 13,
            end: 21,
            cleanPreposition: true,
            date: new Date("2026-11-26T10:00:00Z"),
            field: "do_date",
            hasTime: false,
          },
        ],
        links: [],
        projectId: null,
        unmatchedProjectName: null,
        labels: [],
        priority: null,
        durationMinutes: null,
        recurrence: null,
        date: new Date("2026-11-26T10:00:00Z"),
        dateField: "do_date",
        hasTime: false,
      },
      dismissToken,
    });

    const chip = screen.getByTestId("task-nlp-chip");
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveTextContent(/Do:/i);

    const dismissBtn = screen.getByRole("button", {
      name: /ignore detected date/i,
    });
    fireEvent.click(dismissBtn);
    expect(dismissToken).toHaveBeenCalledWith("date:tomorrow");
  });

  it("dismisses right-most active chip on Backspace at cursor position 0", () => {
    const dismissToken = vi.fn();
    renderTaskView({
      mode: "create",
      content: "Call dentist p1 tomorrow",
      nlpDraft: {
        cleanedTitle: "Call dentist",
        tokens: [
          {
            key: "priority:p1",
            kind: "priority",
            label: "P1",
            matchedText: "p1",
            start: 13,
            end: 15,
            priority: 1,
          },
          {
            key: "date:tomorrow",
            kind: "date",
            label: "Do: Tomorrow",
            matchedText: "tomorrow",
            start: 16,
            end: 24,
            cleanPreposition: true,
            date: new Date("2026-11-26T10:00:00Z"),
            field: "do_date",
            hasTime: false,
          },
        ],
        links: [],
        projectId: null,
        unmatchedProjectName: null,
        labels: [],
        priority: 1,
        durationMinutes: null,
        recurrence: null,
        date: new Date("2026-11-26T10:00:00Z"),
        dateField: "do_date",
        hasTime: false,
      },
      dismissToken,
    });

    const input = screen.getByLabelText("Task content") as HTMLInputElement;
    input.setSelectionRange(0, 0);
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(dismissToken).toHaveBeenCalledWith("date:tomorrow");
  });

  it("renders explicit Create #name button for unmatched project token", async () => {
    mockCreateProjectMutateAsync.mockResolvedValueOnce({
      id: "new-proj-1",
      name: "newproj",
    });
    const setSelectedProjectId = vi.fn();
    const setContent = vi.fn();

    renderTaskView({
      mode: "create",
      content: "Plan launch #newproj",
      setSelectedProjectId,
      setContent,
      nlpDraft: {
        cleanedTitle: "Plan launch #newproj",
        tokens: [
          {
            key: "project:newproj",
            kind: "project",
            label: "#newproj",
            matchedText: "#newproj",
            start: 12,
            end: 20,
            rawName: "newproj",
            projectId: null,
          },
        ],
        links: [],
        projectId: null,
        unmatchedProjectName: "newproj",
        labels: [],
        priority: null,
        durationMinutes: null,
        recurrence: null,
        date: null,
        dateField: null,
        hasTime: false,
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /create #newproj/i }));

    await vi.waitFor(() => {
      expect(mockCreateProjectMutateAsync).toHaveBeenCalledWith({
        name: "newproj",
        color: "#D0BCFF",
      });
      expect(setSelectedProjectId).toHaveBeenCalledWith("new-proj-1");
      expect(setContent).toHaveBeenCalledWith("Plan launch");
    });
  });

  it("does not render live NLP date chip in edit mode", () => {
    renderTaskView({
      mode: "edit",
      task: baseTask,
      nlpDraft: {
        cleanedTitle: "Call dentist",
        tokens: [
          {
            key: "date:tomorrow",
            kind: "date",
            label: "Do: Tomorrow",
            matchedText: "tomorrow",
            start: 13,
            end: 21,
            cleanPreposition: true,
            date: new Date("2026-11-26T10:00:00Z"),
            field: "do_date",
            hasTime: false,
          },
        ],
        links: [],
        projectId: null,
        unmatchedProjectName: null,
        labels: [],
        priority: null,
        durationMinutes: null,
        recurrence: null,
        date: new Date("2026-11-26T10:00:00Z"),
        dateField: "do_date",
        hasTime: false,
      },
    });

    expect(screen.queryByTestId("task-nlp-chip")).not.toBeInTheDocument();
  });

  it("displays desktop-only hint Shift+↵ add another in creation mode", () => {
    renderTaskView({ mode: "create" });
    expect(screen.getByText(/Shift\+↵ add another/i)).toBeInTheDocument();
  });

  it("splits pasted checklist into title + draft steps when title is empty in create mode", () => {
    mockNotify.mockClear();
    const setContent = vi.fn();
    const setDraftSubtasks = vi.fn();
    const setShowSubtasks = vi.fn();

    renderTaskView({
      mode: "create",
      content: "",
      setContent,
      draftSubtasks: [],
      setDraftSubtasks,
      setShowSubtasks,
    });

    const input = screen.getByLabelText("Task content");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "- Plan trip\n- [ ] Book flights\n- [x] Pack bags",
      },
    });

    expect(setContent).toHaveBeenCalledWith("Plan trip");
    expect(setDraftSubtasks).toHaveBeenCalledWith([
      "Book flights",
      "Pack bags",
    ]);
    expect(setShowSubtasks).toHaveBeenCalledWith(true);
    expect(mockNotify).toHaveBeenCalledWith("Added 2 steps");
  });

  it("appends all pasted checklist lines as draft steps when title is already filled in create mode", () => {
    mockNotify.mockClear();
    const setContent = vi.fn();
    const setDraftSubtasks = vi.fn();
    const setShowSubtasks = vi.fn();

    renderTaskView({
      mode: "create",
      content: "Existing title",
      setContent,
      draftSubtasks: ["Existing step"],
      setDraftSubtasks,
      setShowSubtasks,
    });

    const input = screen.getByLabelText("Task content");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "1. First new step\n2. Second new step",
      },
    });

    expect(setContent).not.toHaveBeenCalled();
    expect(setDraftSubtasks).toHaveBeenCalledWith([
      "Existing step",
      "First new step",
      "Second new step",
    ]);
    expect(setShowSubtasks).toHaveBeenCalledWith(true);
    expect(mockNotify).toHaveBeenCalledWith("Added 2 steps");
  });

  it("persists pasted checklist steps via useCreateTasks in edit mode when title is non-empty", () => {
    mockNotify.mockClear();
    mockCreateTasksMutate.mockClear();
    const setShowSubtasks = vi.fn();

    renderTaskView({
      mode: "edit",
      task: baseTask,
      content: "Test Task",
      selectedProjectId: "project-1",
      setShowSubtasks,
    });

    const input = screen.getByLabelText("Task content");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "- Step A\n- Step B",
      },
    });

    expect(mockCreateTasksMutate).toHaveBeenCalledWith([
      {
        content: "Step A",
        project_id: "project-1",
        parent_id: "task-1",
        priority: 4,
      },
      {
        content: "Step B",
        project_id: "project-1",
        parent_id: "task-1",
        priority: 4,
      },
    ]);
    expect(setShowSubtasks).toHaveBeenCalledWith(true);
    expect(mockNotify).toHaveBeenCalledWith("Added 2 steps");
  });

  it("collapses plain wrapped multi-line prose without list markers into spaces", () => {
    mockNotify.mockClear();
    const setContent = vi.fn();
    const setDraftSubtasks = vi.fn();

    renderTaskView({
      mode: "create",
      content: "",
      setContent,
      setDraftSubtasks,
    });

    const input = screen.getByLabelText("Task content");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "Wrapped prose line one\nline two without markers",
      },
    });

    expect(setContent).toHaveBeenCalledWith(
      "Wrapped prose line one line two without markers",
    );
    expect(setDraftSubtasks).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });
});

describe("TaskView - mobile thumb-zone temporal preset chips", () => {
  it("renders Today, Evening, and Tomorrow chips on mobile sheet in both create and edit modes", () => {
    const { unmount } = renderTaskView(
      { mode: "create", isMobile: true },
      "sheet",
    );
    const createGroup = screen.getByTestId("mobile-temporal-presets");
    expect(createGroup).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Evening" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tomorrow" }),
    ).toBeInTheDocument();
    unmount();

    renderTaskView({ mode: "edit", task: baseTask, isMobile: true }, "sheet");
    expect(screen.getByTestId("mobile-temporal-presets")).toBeInTheDocument();
  });

  it("does not render mobile preset chips on desktop (> 640px) or in panel layout", () => {
    const { unmount } = renderTaskView(
      { mode: "create", isMobile: false },
      "sheet",
    );
    expect(
      screen.queryByTestId("mobile-temporal-presets"),
    ).not.toBeInTheDocument();
    unmount();

    renderTaskView({ mode: "edit", task: baseTask, isMobile: true }, "panel");
    expect(
      screen.queryByTestId("mobile-temporal-presets"),
    ).not.toBeInTheDocument();
  });

  it("pins the preset chip row directly above the footer and outside the scrollable body", () => {
    renderTaskView({ mode: "create", isMobile: true }, "sheet");

    const body = screen.getByTestId("task-sheet-body");
    const presets = screen.getByTestId("mobile-temporal-presets");
    const footer = screen.getByTestId("task-sheet-footer");

    expect(body).toHaveClass("overflow-y-auto");
    expect(body.contains(presets)).toBe(false);
    expect(presets).toHaveClass("shrink-0");
    expect(presets.nextElementSibling).toBe(footer);
    expect(footer).toHaveClass("shrink-0");
    expect(footer.className).toContain("env(safe-area-inset-bottom)");
  });

  it("tapping Today sets do_date to today (date-only) and is_evening false without altering due_date", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 10, 30, 0, 0));
      const setDoDate = vi.fn();
      const setDueDate = vi.fn();
      const setIsEvening = vi.fn();
      const existingDueDate = new Date(2026, 11, 10, 12, 0, 0, 0);

      renderTaskView(
        {
          mode: "create",
          isMobile: true,
          dueDate: existingDueDate,
          setDoDate,
          setDueDate,
          setIsEvening,
        },
        "sheet",
      );

      fireEvent.click(screen.getByRole("button", { name: "Today" }));

      expect(setDueDate).not.toHaveBeenCalled();
      expect(setIsEvening).toHaveBeenCalledWith(false);
      expect(setDoDate).toHaveBeenCalledTimes(1);
      const passedDate = setDoDate.mock.calls[0][0] as Date;
      expect(passedDate.getFullYear()).toBe(2026);
      expect(passedDate.getMonth()).toBe(11);
      expect(passedDate.getDate()).toBe(3);
      expect(passedDate.getHours()).toBe(0);
      expect(passedDate.getMinutes()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tapping Evening sets do_date to today date-only before 18:00 and rolls to tomorrow date-only at/after 18:00", () => {
    vi.useFakeTimers();
    try {
      // Before 18:00 -> today date-only
      vi.setSystemTime(new Date(2026, 11, 3, 14, 0, 0, 0));
      const setDoDateBefore = vi.fn();
      const setDueDateBefore = vi.fn();
      const setIsEveningBefore = vi.fn();

      const { unmount } = renderTaskView(
        {
          mode: "create",
          isMobile: true,
          setDoDate: setDoDateBefore,
          setDueDate: setDueDateBefore,
          setIsEvening: setIsEveningBefore,
        },
        "sheet",
      );

      fireEvent.click(screen.getByRole("button", { name: "Evening" }));
      expect(setDueDateBefore).not.toHaveBeenCalled();
      expect(setIsEveningBefore).toHaveBeenCalledWith(true);
      const beforeDate = setDoDateBefore.mock.calls[0][0] as Date;
      expect(beforeDate.getDate()).toBe(3);
      expect(beforeDate.getHours()).toBe(0);
      expect(beforeDate.getMinutes()).toBe(0);
      unmount();

      // At/after 18:00 -> rolls to tomorrow date-only
      vi.setSystemTime(new Date(2026, 11, 3, 18, 0, 0, 0));
      const setDoDateAfter = vi.fn();
      const setIsEveningAfter = vi.fn();

      renderTaskView(
        {
          mode: "edit",
          task: baseTask,
          isMobile: true,
          setDoDate: setDoDateAfter,
          setIsEvening: setIsEveningAfter,
        },
        "sheet",
      );

      fireEvent.click(screen.getByRole("button", { name: "Evening" }));
      expect(setIsEveningAfter).toHaveBeenCalledWith(true);
      const afterDate = setDoDateAfter.mock.calls[0][0] as Date;
      expect(afterDate.getDate()).toBe(4);
      expect(afterDate.getHours()).toBe(0);
      expect(afterDate.getMinutes()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tapping Tomorrow sets tomorrow date-only when unscheduled, or preserves existing time on do_date", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 10, 0, 0, 0));

      // No existing do_date -> tomorrow date-only
      const setDoDatePlain = vi.fn();
      const setDueDatePlain = vi.fn();
      const setIsEveningPlain = vi.fn();
      const { unmount } = renderTaskView(
        {
          mode: "create",
          isMobile: true,
          doDate: undefined,
          setDoDate: setDoDatePlain,
          setDueDate: setDueDatePlain,
          setIsEvening: setIsEveningPlain,
        },
        "sheet",
      );

      fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
      expect(setDueDatePlain).not.toHaveBeenCalled();
      expect(setIsEveningPlain).toHaveBeenCalledWith(false);
      const plainDate = setDoDatePlain.mock.calls[0][0] as Date;
      expect(plainDate.getDate()).toBe(4);
      expect(plainDate.getHours()).toBe(0);
      expect(plainDate.getMinutes()).toBe(0);
      unmount();

      // Existing do_date with time (09:45) -> preserves 09:45 on tomorrow
      const setDoDateTimed = vi.fn();
      const setIsEveningTimed = vi.fn();
      renderTaskView(
        {
          mode: "edit",
          task: baseTask,
          isMobile: true,
          doDate: new Date(2026, 11, 3, 9, 45, 0, 0),
          setDoDate: setDoDateTimed,
          setIsEvening: setIsEveningTimed,
        },
        "sheet",
      );

      fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
      expect(setIsEveningTimed).toHaveBeenCalledWith(false);
      const timedDate = setDoDateTimed.mock.calls[0][0] as Date;
      expect(timedDate.getDate()).toBe(4);
      expect(timedDate.getHours()).toBe(9);
      expect(timedDate.getMinutes()).toBe(45);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reflects active state via aria-pressed and clears do_date and is_evening when re-tapped", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 10, 0, 0, 0));
      const setDoDate = vi.fn();
      const setIsEvening = vi.fn();

      renderTaskView(
        {
          mode: "edit",
          task: baseTask,
          isMobile: true,
          doDate: new Date(2026, 11, 3, 18, 0, 0, 0),
          isEvening: true,
          setDoDate,
          setIsEvening,
        },
        "sheet",
      );

      const todayBtn = screen.getByRole("button", { name: "Today" });
      const eveningBtn = screen.getByRole("button", { name: "Evening" });
      const tomorrowBtn = screen.getByRole("button", { name: "Tomorrow" });

      expect(todayBtn).toHaveAttribute("aria-pressed", "false");
      expect(eveningBtn).toHaveAttribute("aria-pressed", "true");
      expect(tomorrowBtn).toHaveAttribute("aria-pressed", "false");

      fireEvent.click(eveningBtn);
      expect(setDoDate).toHaveBeenCalledWith(undefined);
      expect(setIsEvening).toHaveBeenCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
