import React, { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

let mockIsDrawer = false;
let mockIsMobile = false;

if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

vi.mock("@/components/ui/responsive-dialog", () => ({
  useIsDrawer: () => mockIsDrawer,
  ResponsiveDialog: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (
    <div data-testid="responsive-dialog" data-open={String(open)}>
      {children}
    </div>
  ),
  ResponsiveDialogContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="responsive-dialog-content">{children}</div>
  ),
  ResponsiveDialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ResponsiveDialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="popover">{children}</div>
  ),
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  PopoverContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="popover-content">{children}</div>
  ),
}));

vi.mock("@/components/ui/date-time-wizard", () => ({
  DateTimeWizard: ({
    title,
    onClose,
  }: {
    title?: string;
    onClose: () => void;
  }) => (
    <div data-testid="date-time-wizard" data-title={title ?? ""}>
      <button type="button" onClick={onClose}>
        Done
      </button>
    </div>
  ),
  DateTimeWizardSubView: ({
    headerLabel,
    backAriaLabel,
    onBack,
    title,
    onClose,
  }: {
    headerLabel: string;
    backAriaLabel: string;
    onBack: () => void;
    title?: string;
    onClose: () => void;
  }) => (
    <div>
      <button type="button" aria-label={backAriaLabel} onClick={onBack}>
        Back
      </button>
      <span>{headerLabel}</span>
      <div data-testid="date-time-wizard" data-title={title ?? ""}>
        <button type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  ),
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useProjectMutations", () => ({
  useCreateProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/hooks/useTimeFormat", () => ({
  useTimeFormat: () => ({
    formatDateWithTime: () => "Dec 7, 12:00 PM",
    formatTime: () => "12:00 PM",
  }),
}));

vi.mock("@/lib/hooks/useIsMobile", () => ({
  useIsMobile: () => mockIsMobile,
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => !mockIsMobile,
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

vi.mock("@/lib/hooks/useScrollIsolation", () => ({
  useScrollIsolation: vi.fn(),
}));

vi.mock("@/lib/hooks/useHorizontalScroll", () => ({
  useHorizontalScroll: () => ({ current: null }),
}));

// Mocks for TaskView
vi.mock("@/lib/hooks/useStartTaskFocus", () => ({
  useStartTaskFocus: () => vi.fn(),
}));

vi.mock("@/lib/hooks/useSubtasks", () => ({
  useSubtasks: () => ({ data: [] }),
}));

vi.mock("@/lib/hooks/useTaskMutations", () => ({
  useCreateTasks: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

// Mocks for EventView
vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: true }),
}));

vi.mock("@/lib/hooks/useProfile", () => ({
  useProfile: () => ({ profile: null }),
}));

vi.mock("@/lib/hooks/useCalendarEventMutations", () => ({
  useCreateCalendarEvent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateCalendarEvent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteCalendarEvent: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/lib/store/calendarStore", () => ({
  useCalendarStore: (selector: (s: { events: unknown[] }) => unknown) =>
    selector({ events: [] }),
}));

vi.mock("@/lib/store/locationHistoryStore", () => ({
  useLocationHistoryStore: (
    selector: (s: { locations: string[]; addLocation: () => void }) => unknown,
  ) => selector({ locations: [], addLocation: vi.fn() }),
}));

vi.mock("@/components/ui/DeleteConfirmationDialog", () => ({
  DeleteConfirmationDialog: () => null,
}));

import { TaskDatePicker } from "@/components/tasks/shared/TaskDatePicker";
import { TaskView } from "@/components/tasks/TaskView";
import { TaskEditorContext } from "@/components/tasks/TaskEditorProvider";
import type { TaskEditorState } from "@/lib/types/task-view";
import { EventView } from "@/components/calendar/EventView";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";

function makeTaskEditorState(
  overrides: Partial<TaskEditorState> = {},
): TaskEditorState {
  return {
    mode: "create",
    task: null,
    form: {} as TaskEditorState["form"],
    content: "",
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
    inboxProjectId: null,
    projects: [],
    isMobile: true,
    hasContent: false,
    isPending: false,
    showDeleteDialog: false,
    setShowDeleteDialog: vi.fn(),
    deleteTitle: "",
    deleteDescription: "",
    onSubmit: vi.fn(),
    onDeleteRequest: vi.fn(),
    onConfirmDelete: vi.fn(),
    onKeyDown: vi.fn(),
    errors: {},
    autoFocusTitle: false,
    nlpDraft: null,
    dismissedTokenKeys: [],
    dismissToken: vi.fn(),
    ...overrides,
  };
}

function StatefulTaskView() {
  const [doDatePickerOpen, setDoDatePickerOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const state = makeTaskEditorState({
    isMobile: mockIsMobile,
    doDatePickerOpen,
    setDoDatePickerOpen,
    datePickerOpen,
    setDatePickerOpen,
  });
  return (
    <TaskEditorContext.Provider value={state}>
      <TaskView layout="sheet" />
    </TaskEditorContext.Provider>
  );
}

describe("Inline date/time picker sub-views", () => {
  beforeEach(() => {
    mockIsDrawer = false;
    mockIsMobile = false;
    vi.mocked(useBackNavigation).mockClear();
  });

  describe("TaskDatePicker", () => {
    it("uses Popover on desktop (non-mobile, non-drawer)", () => {
      mockIsDrawer = false;
      mockIsMobile = false;

      render(
        <TaskDatePicker
          date={undefined}
          setDate={vi.fn()}
          isMobile={false}
          open={false}
          onOpenChange={vi.fn()}
          title="Due Date"
        />,
      );

      expect(screen.getByTestId("popover")).toBeInTheDocument();
      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
    });

    it("uses ResponsiveDialog on top-level mobile (isMobile=true, isDrawer=false)", () => {
      mockIsDrawer = false;
      mockIsMobile = true;

      render(
        <TaskDatePicker
          date={undefined}
          setDate={vi.fn()}
          isMobile={true}
          open={false}
          onOpenChange={vi.fn()}
          title="Due Date"
        />,
      );

      expect(screen.getByTestId("responsive-dialog")).toBeInTheDocument();
      expect(screen.queryByTestId("popover")).toBeNull();
    });

    it("does NOT render a nested ResponsiveDialog when inside a mobile drawer (isDrawer=true)", () => {
      mockIsDrawer = true;
      mockIsMobile = true;
      const onOpenChange = vi.fn();

      render(
        <TaskDatePicker
          date={undefined}
          setDate={vi.fn()}
          isMobile={true}
          open={false}
          onOpenChange={onOpenChange}
          title="Due Date"
          inlineInDrawer
        />,
      );

      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.queryByTestId("popover")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /set due date/i }));
      expect(onOpenChange).toHaveBeenCalledWith(true);
    });

    it("renders anchored Popover on desktop modal (isDrawer=false)", () => {
      mockIsDrawer = false;
      mockIsMobile = false;
      const onOpenChange = vi.fn();

      render(
        <TaskDatePicker
          date={undefined}
          setDate={vi.fn()}
          isMobile={false}
          open={false}
          onOpenChange={onOpenChange}
          title="Due Date"
          inlineInDrawer
        />,
      );

      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.getByTestId("popover")).toBeInTheDocument();
    });
  });

  describe("TaskView inside mobile drawer and desktop modal", () => {
    it("swaps to inline DateTimeWizard sub-view with Back button on mobile drawer", () => {
      mockIsDrawer = true;
      mockIsMobile = true;

      render(<StatefulTaskView />);

      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.queryByTestId("date-time-wizard")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /set do date/i }));

      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.getByTestId("date-time-wizard")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /back/i })).toBeInTheDocument();
      expect(useBackNavigation).toHaveBeenLastCalledWith(
        true,
        expect.any(Function),
      );

      fireEvent.click(screen.getByRole("button", { name: /back/i }));

      expect(screen.queryByTestId("date-time-wizard")).toBeNull();
      expect(
        screen.getByRole("button", { name: /set due date/i }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /set due date/i }));
      expect(screen.getByTestId("date-time-wizard")).toBeInTheDocument();

      const latestCalls = vi.mocked(useBackNavigation).mock.calls;
      act(() => {
        latestCalls[latestCalls.length - 1][1]();
      });
      expect(screen.queryByTestId("date-time-wizard")).toBeNull();
    });

    it("uses anchored Popover on desktop modal instead of inline sub-view", () => {
      mockIsDrawer = false;
      mockIsMobile = false;

      render(<StatefulTaskView />);

      expect(screen.getAllByTestId("popover").length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
    });
  });

  describe("EventView inside mobile drawer and desktop modal", () => {
    it("swaps to inline DateTimeWizard sub-view with Back button for start/end pickers on mobile drawer", () => {
      mockIsDrawer = true;
      mockIsMobile = true;

      render(<EventView open={true} onClose={vi.fn()} />);

      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.queryByTestId("date-time-wizard")).toBeNull();

      fireEvent.click(
        screen.getByRole("button", { name: /start date and time/i }),
      );

      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.getByTestId("date-time-wizard")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /back/i })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /back/i }));
      expect(screen.queryByTestId("date-time-wizard")).toBeNull();

      fireEvent.click(
        screen.getByRole("button", { name: /end date and time/i }),
      );
      expect(screen.queryByTestId("responsive-dialog")).toBeNull();
      expect(screen.getByTestId("date-time-wizard")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /done/i }));
      expect(screen.queryByTestId("date-time-wizard")).toBeNull();
    });

    it("uses anchored Popover for start/end pickers on desktop modal", () => {
      mockIsDrawer = false;
      mockIsMobile = false;

      render(<EventView open={true} onClose={vi.fn()} />);

      expect(screen.getAllByTestId("popover").length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
    });
  });
});
