import { useState } from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi } from "vitest";
import SubtaskList from "@/components/tasks/SubtaskList";

const {
  mockTrigger,
  mockUseSubtasks,
  mockToggleMutate,
  mockCreateTasksMutate,
  mockNotify,
} = vi.hoisted(() => ({
  mockTrigger: vi.fn(),
  mockUseSubtasks: vi.fn((): { data: unknown[] } => ({ data: [] })),
  mockToggleMutate: vi.fn(),
  mockCreateTasksMutate: vi.fn(),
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

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: mockTrigger }),
}));

vi.mock("@/lib/hooks/useSubtasks", () => ({
  useSubtasks: () => mockUseSubtasks(),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTask: () => ({ mutate: vi.fn() }),
  useCreateTasks: () => ({ mutate: mockCreateTasksMutate }),
  useToggleTask: () => ({ mutate: mockToggleMutate }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useUpdateTask: () => ({ mutate: vi.fn() }),
  useReorderTasks: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: vi.fn(() => ({ isGuestMode: true, user: { id: "user-123" } })),
  useOptionalAuth: vi.fn(() => ({
    isGuestMode: true,
    user: { id: "user-123" },
  })),
}));

function renderDraftSubtaskList() {
  const queryClient = new QueryClient();

  function Wrapper() {
    const [draftSubtasks, setDraftSubtasks] = useState<string[]>([]);
    return (
      <SubtaskList
        projectId={null}
        draftSubtasks={draftSubtasks}
        onDraftSubtasksChange={setDraftSubtasks}
      />
    );
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <Wrapper />
    </QueryClientProvider>,
  );
}

describe("SubtaskList - create view Enter-key flow", () => {
  it("stays visible after adding a subtask, so more can be added without re-opening anything", () => {
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.change(input, { target: { value: "First step" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByText("First step")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Add a step...")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "Second step" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByText("First step")).toBeInTheDocument();
    expect(screen.getByText("Second step")).toBeInTheDocument();
  });
});

describe("SubtaskList - add-step button", () => {
  it("clicking the Plus icon submits the input, same as pressing Enter", () => {
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    const addButton = screen.getByRole("button", { name: "Add step" });

    expect(addButton).toBeDisabled();

    fireEvent.change(input, { target: { value: "First step" } });
    expect(addButton).toBeEnabled();

    fireEvent.click(addButton);

    expect(screen.getByText("First step")).toBeInTheDocument();
    expect(input).toHaveValue("");
  });
});

describe("SubtaskList - mobile delete affordance", () => {
  it("is visible by default and only hover-gated at desktop widths", () => {
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.change(input, { target: { value: "First step" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const deleteButton = screen.getByRole("button", {
      name: "Delete step",
    });
    expect(deleteButton).toHaveClass("opacity-100");
    expect(deleteButton).toHaveClass("md:opacity-0");
    expect(deleteButton).toHaveClass("md:group-hover:opacity-100");
    expect(deleteButton.className).not.toMatch(/(?<!md:)group-hover:opacity/);

    expect(deleteButton).toHaveClass("text-muted-foreground");
    expect(deleteButton).toHaveClass("hover:text-destructive");
    expect(deleteButton).not.toHaveClass("text-destructive");
  });

  it("in checklist mode renders only checkboxes and step text without add-step or delete controls", () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <SubtaskList
          projectId={null}
          draftSubtasks={["Review notes", "Send follow-up"]}
          onDraftSubtasksChange={vi.fn()}
          mode="checklist"
        />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("subtask-checklist")).toBeInTheDocument();
    expect(screen.getByText("Review notes")).toBeInTheDocument();
    expect(screen.getByText("Send follow-up")).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Add a step..."),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete step" }),
    ).not.toBeInTheDocument();
  });
});

describe("SubtaskList - step input shortcut bubbling", () => {
  it("does not intercept Ctrl+Enter or Cmd+Enter so it bubbles to parent task save", () => {
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.change(input, { target: { value: "Uncommitted step" } });

    const notPreventedMeta = fireEvent.keyDown(input, {
      key: "Enter",
      metaKey: true,
    });
    expect(notPreventedMeta).toBe(true);

    const notPreventedCtrl = fireEvent.keyDown(input, {
      key: "Enter",
      ctrlKey: true,
    });
    expect(notPreventedCtrl).toBe(true);

    expect(screen.queryByText("Uncommitted step")).toBeNull();
    expect(input).toHaveValue("Uncommitted step");
  });

  it("supports controlled pendingContent and onPendingContentChange", () => {
    const onPendingContentChange = vi.fn();
    const queryClient = new QueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <SubtaskList
          projectId={null}
          draftSubtasks={[]}
          pendingContent="Controlled step text"
          onPendingContentChange={onPendingContentChange}
        />
      </QueryClientProvider>,
    );

    const input = screen.getByPlaceholderText("Add a step...");
    expect(input).toHaveValue("Controlled step text");

    fireEvent.change(input, { target: { value: "New step text" } });
    expect(onPendingContentChange).toHaveBeenCalledWith("New step text");
  });
});

describe("SubtaskList - keyboard navigation contract", () => {
  it("commits on non-empty Enter and leaves blank focused input ready for next entry", () => {
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.change(input, { target: { value: "Step 1" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByText("Step 1")).toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(document.activeElement).toBe(input);
  });

  it("calls onCollapse when pressing Enter on an empty step input", () => {
    const onCollapse = vi.fn();
    const queryClient = new QueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <SubtaskList
          projectId={null}
          draftSubtasks={[]}
          onCollapse={onCollapse}
        />
      </QueryClientProvider>,
    );

    const input = screen.getByPlaceholderText("Add a step...");
    expect(input).toHaveValue("");

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("does not delete prior step and collapses or blurs when Backspace is pressed on empty input", () => {
    const queryClient = new QueryClient();
    const onCollapse = vi.fn();

    function Wrapper() {
      const [draftSubtasks, setDraftSubtasks] = useState<string[]>([
        "First step",
        "Second step",
      ]);
      return (
        <SubtaskList
          projectId={null}
          draftSubtasks={draftSubtasks}
          onDraftSubtasksChange={setDraftSubtasks}
          onCollapse={onCollapse}
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Wrapper />
      </QueryClientProvider>,
    );

    const input = screen.getByPlaceholderText("Add a step...");
    expect(input).toHaveValue("");

    fireEvent.keyDown(input, { key: "Backspace" });

    // Prior steps must remain untouched
    expect(screen.getByText("First step")).toBeInTheDocument();
    expect(screen.getByText("Second step")).toBeInTheDocument();
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("reverts to original content when cleared and blurred during edit", () => {
    const queryClient = new QueryClient();

    function Wrapper() {
      const [draftSubtasks, setDraftSubtasks] = useState<string[]>([
        "Original Step Content",
      ]);
      return (
        <SubtaskList
          projectId={null}
          draftSubtasks={draftSubtasks}
          onDraftSubtasksChange={setDraftSubtasks}
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Wrapper />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByText("Original Step Content"));
    const editInput = screen.getByLabelText("Edit step");
    expect(editInput).toHaveValue("Original Step Content");

    fireEvent.change(editInput, { target: { value: "" } });
    fireEvent.blur(editInput);

    // Should revert to original content instead of deleting
    expect(screen.getByText("Original Step Content")).toBeInTheDocument();
  });

  it("triggers an undo toast when a subtask is deleted via trash button", () => {
    const queryClient = new QueryClient();
    mockNotify.mockClear();

    function Wrapper() {
      const [draftSubtasks, setDraftSubtasks] = useState<string[]>([
        "Step to delete",
      ]);
      return (
        <SubtaskList
          projectId={null}
          draftSubtasks={draftSubtasks}
          onDraftSubtasksChange={setDraftSubtasks}
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Wrapper />
      </QueryClientProvider>,
    );

    const deleteBtn = screen.getByRole("button", { name: "Delete step" });
    fireEvent.click(deleteBtn);

    expect(screen.queryByText("Step to delete")).toBeNull();
    expect(mockNotify).toHaveBeenCalledWith(
      "Step deleted",
      expect.objectContaining({
        action: expect.objectContaining({
          label: "Undo",
          onClick: expect.any(Function),
        }),
      }),
    );

    // Call the undo action to verify restoration
    const undoCall = mockNotify.mock.calls[0];
    const undoAction = undoCall[1].action.onClick;
    act(() => {
      undoAction();
    });

    expect(screen.getByText("Step to delete")).toBeInTheDocument();
  });

  it("deletes step and focuses preceding step when Backspace is pressed on empty edit input", () => {
    const queryClient = new QueryClient();

    function Wrapper() {
      const [draftSubtasks, setDraftSubtasks] = useState<string[]>([
        "Step 1",
        "Step 2",
      ]);
      return (
        <SubtaskList
          projectId={null}
          draftSubtasks={draftSubtasks}
          onDraftSubtasksChange={setDraftSubtasks}
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Wrapper />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByText("Step 2"));
    const editInput = screen.getByLabelText("Edit step");
    expect(editInput).toHaveValue("Step 2");

    fireEvent.change(editInput, { target: { value: "" } });
    fireEvent.keyDown(editInput, { key: "Backspace" });

    expect(screen.queryByText("Step 2")).toBeNull();
    const prevEditInput = screen.getByLabelText("Edit step");
    expect(prevEditInput).toBeInTheDocument();
    expect(prevEditInput).toHaveValue("Step 1");
  });

  it("clears draft text and blurs input without collapsing when Escape is pressed", () => {
    const onCollapse = vi.fn();
    const queryClient = new QueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <SubtaskList
          projectId={null}
          draftSubtasks={["Existing step"]}
          onCollapse={onCollapse}
        />
      </QueryClientProvider>,
    );

    const input = screen.getByPlaceholderText("Add a step...");
    input.focus();
    fireEvent.change(input, { target: { value: "Draft in progress" } });
    expect(input).toHaveValue("Draft in progress");

    fireEvent.keyDown(input, { key: "Escape" });

    expect(input).toHaveValue("");
    expect(document.activeElement).not.toBe(input);
    expect(onCollapse).not.toHaveBeenCalled();
    expect(screen.getByText("Existing step")).toBeInTheDocument();
  });

  it("cancels edit mode without changes when Escape is pressed during edit", () => {
    const queryClient = new QueryClient();

    function Wrapper() {
      const [draftSubtasks, setDraftSubtasks] = useState<string[]>([
        "Original step text",
      ]);
      return (
        <SubtaskList
          projectId={null}
          draftSubtasks={draftSubtasks}
          onDraftSubtasksChange={setDraftSubtasks}
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Wrapper />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByText("Original step text"));
    const editInput = screen.getByLabelText("Edit step");
    fireEvent.change(editInput, { target: { value: "Modified text" } });

    fireEvent.keyDown(editInput, { key: "Escape" });

    expect(screen.queryByLabelText("Edit step")).toBeNull();
    expect(screen.getByText("Original step text")).toBeInTheDocument();
  });

  it("saves edited step text on Enter during edit mode", () => {
    const queryClient = new QueryClient();

    function Wrapper() {
      const [draftSubtasks, setDraftSubtasks] = useState<string[]>([
        "Original step text",
      ]);
      return (
        <SubtaskList
          projectId={null}
          draftSubtasks={draftSubtasks}
          onDraftSubtasksChange={setDraftSubtasks}
        />
      );
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Wrapper />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByText("Original step text"));
    const editInput = screen.getByLabelText("Edit step");
    fireEvent.change(editInput, { target: { value: "Updated step text" } });

    fireEvent.keyDown(editInput, { key: "Enter" });

    expect(screen.queryByLabelText("Edit step")).toBeNull();
    expect(screen.getByText("Updated step text")).toBeInTheDocument();
  });
});

describe("SubtaskList - drag to reorder affordance", () => {
  it("renders drag handles on step rows when allowReorder is true", () => {
    const queryClient = new QueryClient();

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SubtaskList
          projectId={null}
          draftSubtasks={["Step 1", "Step 2"]}
          allowReorder={true}
        />
      </QueryClientProvider>,
    );

    const dragHandles = container.querySelectorAll(".cursor-grab");
    expect(dragHandles).toHaveLength(2);
  });

  it("does not render drag handles when allowReorder is false or omitted", () => {
    const queryClient = new QueryClient();

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SubtaskList
          projectId={null}
          draftSubtasks={["Step 1", "Step 2"]}
          allowReorder={false}
        />
      </QueryClientProvider>,
    );

    const dragHandles = container.querySelectorAll(".cursor-grab");
    expect(dragHandles).toHaveLength(0);
  });
});

describe("SubtaskList - completion haptics", () => {
  function renderPersistedSteps(
    steps: { id: string; is_completed: boolean }[],
  ) {
    mockUseSubtasks.mockReturnValue({
      data: steps.map((s) => ({
        id: s.id,
        content: `Step ${s.id}`,
        is_completed: s.is_completed,
        day_order: 0,
        created_at: "2026-01-01T00:00:00.000Z",
      })),
    });

    return render(
      <QueryClientProvider client={new QueryClient()}>
        <SubtaskList taskId="task-1" projectId={null} />
      </QueryClientProvider>,
    );
  }

  it("pulses 'success' when ticking the step that completes the list", () => {
    mockTrigger.mockClear();
    renderPersistedSteps([
      { id: "s1", is_completed: true },
      { id: "s2", is_completed: false },
    ]);

    fireEvent.click(screen.getAllByRole("checkbox")[1]);

    expect(mockTrigger).toHaveBeenCalledWith("success");
  });

  it("pulses only 'toggle' when steps remain unfinished", () => {
    mockTrigger.mockClear();
    renderPersistedSteps([
      { id: "s1", is_completed: false },
      { id: "s2", is_completed: false },
    ]);

    fireEvent.click(screen.getAllByRole("checkbox")[0]);

    expect(mockTrigger).toHaveBeenCalledWith("toggle");
    expect(mockTrigger).not.toHaveBeenCalledWith("success");
  });

  it("does not pulse 'success' when unticking a step from a completed list", () => {
    mockTrigger.mockClear();
    renderPersistedSteps([
      { id: "s1", is_completed: true },
      { id: "s2", is_completed: true },
    ]);

    fireEvent.click(screen.getAllByRole("checkbox")[0]);

    expect(mockTrigger).not.toHaveBeenCalledWith("success");
  });

  it("activates edit mode when pressing Enter or Space on step title role='button'", () => {
    renderDraftSubtaskList();
    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.change(input, { target: { value: "First step" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter" });

    const stepButton = screen.getByRole("button", { name: "First step" });
    expect(stepButton).toBeInTheDocument();

    fireEvent.keyDown(stepButton, { key: "Enter", code: "Enter" });
    expect(screen.getByLabelText("Edit step")).toBeInTheDocument();
  });
});

describe("SubtaskList - multi-line checklist paste", () => {
  it("appends draft steps verbatim in create mode and shows a 1-line summary toast", () => {
    mockNotify.mockClear();
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "- Buy milk tomorrow\n- [x] Walk the dog\n\n3. Call mom",
      },
    });

    expect(screen.getByText("Buy milk tomorrow")).toBeInTheDocument();
    expect(screen.getByText("Walk the dog")).toBeInTheDocument();
    expect(screen.getByText("Call mom")).toBeInTheDocument();
    expect(mockNotify).toHaveBeenCalledWith("Added 3 steps");
  });

  it("persists batch steps in edit mode via useCreateTasks", () => {
    mockNotify.mockClear();
    mockCreateTasksMutate.mockClear();
    mockUseSubtasks.mockReturnValue({ data: [] });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <SubtaskList taskId="task-42" projectId="proj-1" />
      </QueryClientProvider>,
    );

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "First line\nSecond line",
      },
    });

    expect(mockCreateTasksMutate).toHaveBeenCalledWith([
      {
        content: "First line",
        project_id: "proj-1",
        parent_id: "task-42",
        priority: 4,
      },
      {
        content: "Second line",
        project_id: "proj-1",
        parent_id: "task-42",
        priority: 4,
      },
    ]);
    expect(mockNotify).toHaveBeenCalledWith("Added 2 steps");
  });

  it("caps pasted steps at 50 and shows the limit reached toast", () => {
    mockNotify.mockClear();
    renderDraftSubtaskList();

    const lines = Array.from({ length: 55 }, (_, i) => `- Item ${i + 1}`).join(
      "\n",
    );
    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => lines,
      },
    });

    expect(screen.getByText("Item 1")).toBeInTheDocument();
    expect(screen.getByText("Item 50")).toBeInTheDocument();
    expect(screen.queryByText("Item 51")).not.toBeInTheDocument();
    expect(mockNotify).toHaveBeenCalledWith(
      "Added first 50 steps (limit reached)",
    );
  });

  it("does not intercept single-line paste", () => {
    mockNotify.mockClear();
    renderDraftSubtaskList();

    const input = screen.getByPlaceholderText("Add a step...");
    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "- Single step",
      },
    });

    expect(mockNotify).not.toHaveBeenCalled();
    expect(screen.queryByText("Single step")).not.toBeInTheDocument();
  });
});
