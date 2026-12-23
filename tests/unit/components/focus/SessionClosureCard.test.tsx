import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { format } from "date-fns";
import { SessionClosureCard } from "@/components/focus/SessionClosureCard";
import type { Task } from "@/lib/types/task";
import type { HabitWithEntries } from "@/lib/types/habit";

const { mockPrepareSession, mockSetActiveTaskId, mockSetActiveHabitId } =
  vi.hoisted(() => ({
    mockPrepareSession: vi.fn(),
    mockSetActiveTaskId: vi.fn(),
    mockSetActiveHabitId: vi.fn(),
  }));

vi.mock("@/lib/store/timerStore", () => ({
  useTimerStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      prepareSession: mockPrepareSession,
      setActiveTaskId: mockSetActiveTaskId,
      setActiveHabitId: mockSetActiveHabitId,
    }),
}));

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    user_id: "user-1",
    project_id: null,
    parent_id: null,
    content: "Draft architecture doc",
    description: null,
    priority: 4,
    do_date: null,
    due_date: null,
    is_evening: false,
    day_part: null,
    is_completed: false,
    completed_at: null,
    day_order: 0,
    recurrence: null,
    recurring_series_id: null,
    google_event_id: null,
    google_etag: null,
    version: 1,
    created_at: "2026-12-18T00:00:00.000Z",
    updated_at: "2026-12-18T00:00:00.000Z",
    ...overrides,
  };
}

function makeHabit(
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  return {
    id: "habit-1",
    user_id: "user-1",
    name: "Meditation",
    description: null,
    color: "#4B6CB7",
    icon: null,
    start_date: "2026-12-01",
    archived_at: null,
    sort_order: 0,
    habit_type: "boolean",
    frequency_count: 1,
    frequency_days: 1,
    frequency_period: "day",
    target_type: null,
    target_value: null,
    unit: null,
    question: null,
    reminder_time: null,
    reminder_days: 127,
    show_on_calendar: false,
    default_duration_minutes: null,
    source_uuid: null,
    version: 1,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    entries: [],
    ...overrides,
  };
}

describe("SessionClosureCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Mark task done for an incomplete task and clears activeTaskId on click", () => {
    const onMarkTaskDone = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SessionClosureCard
        prompt={{ taskId: "task-1", habitId: null, durationMinutes: 25 }}
        task={makeTask()}
        onMarkTaskDone={onMarkTaskDone}
        onStartTimer={vi.fn()}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("Draft architecture doc")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mark task done" }));

    expect(onMarkTaskDone).toHaveBeenCalledWith("task-1");
    expect(mockSetActiveTaskId).toHaveBeenCalledWith(null);
    expect(onDismiss).toHaveBeenCalled();
  });

  it("offers 1-tap Log habit done for Boolean Habit without silent mutation", () => {
    const onLogHabitEntry = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SessionClosureCard
        prompt={{ taskId: null, habitId: "habit-1", durationMinutes: 25 }}
        task={null}
        habit={makeHabit({ habit_type: "boolean" })}
        onMarkTaskDone={vi.fn()}
        onLogHabitEntry={onLogHabitEntry}
        onStartTimer={vi.fn()}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText("Meditation")).toBeInTheDocument();
    expect(onLogHabitEntry).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Log habit done" }));

    expect(onLogHabitEntry).toHaveBeenCalledWith("habit-1", 1);
    expect(mockSetActiveHabitId).toHaveBeenCalledWith(null);
    expect(onDismiss).toHaveBeenCalled();
  });

  it("hides Log habit done when Boolean Habit is already completed today", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");

    render(
      <SessionClosureCard
        prompt={{ taskId: null, habitId: "habit-1", durationMinutes: 25 }}
        task={null}
        habit={makeHabit({
          habit_type: "boolean",
          entries: [
            {
              id: "e1",
              habit_id: "habit-1",
              date: todayStr,
              value: 1,
              created_at: "2026-12-18T08:00:00.000Z",
            },
          ],
        })}
        onMarkTaskDone={vi.fn()}
        onLogHabitEntry={vi.fn()}
        onStartTimer={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Log habit done" }),
    ).not.toBeInTheDocument();
  });

  it("offers +{minutes} min and quick quantity entry for Measurable Habit", () => {
    const todayStr = format(new Date(), "yyyy-MM-dd");
    const onLogHabitEntry = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SessionClosureCard
        prompt={{ taskId: null, habitId: "habit-2", durationMinutes: 25 }}
        task={null}
        habit={makeHabit({
          id: "habit-2",
          name: "Deep Reading",
          habit_type: "measurable",
          unit: "min",
          entries: [
            {
              id: "e1",
              habit_id: "habit-2",
              date: todayStr,
              value: 15,
              created_at: "2026-12-18T08:00:00.000Z",
            },
          ],
        })}
        onMarkTaskDone={vi.fn()}
        onLogHabitEntry={onLogHabitEntry}
        onStartTimer={vi.fn()}
        onDismiss={onDismiss}
      />,
    );

    expect(onLogHabitEntry).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "+25 min" }));
    expect(onLogHabitEntry).toHaveBeenCalledWith("habit-2", 40);
    expect(onDismiss).toHaveBeenCalled();
  });

  it("allows logging a custom quantity for Measurable Habit and preserves habitId on +15m", () => {
    const onLogHabitEntry = vi.fn();
    const onStartTimer = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SessionClosureCard
        prompt={{ taskId: null, habitId: "habit-2", durationMinutes: 25 }}
        task={null}
        habit={makeHabit({
          id: "habit-2",
          name: "Deep Reading",
          habit_type: "measurable",
          unit: "pages",
        })}
        onMarkTaskDone={vi.fn()}
        onLogHabitEntry={onLogHabitEntry}
        onStartTimer={onStartTimer}
        onDismiss={onDismiss}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "+25 min" }),
    ).not.toBeInTheDocument();

    const qtyInput = screen.getByLabelText("Habit quantity");
    fireEvent.change(qtyInput, { target: { value: "12" } });
    fireEvent.blur(qtyInput);
    fireEvent.click(screen.getByRole("button", { name: "Log" }));
    expect(onLogHabitEntry).toHaveBeenCalledWith("habit-2", 12);

    fireEvent.click(screen.getByRole("button", { name: "+15m" }));
    expect(mockPrepareSession).toHaveBeenCalledWith(
      "focus",
      15 * 60,
      null,
      "habit-2",
    );
    expect(onStartTimer).toHaveBeenCalledWith(undefined, "habit-2");
  });

  it("suppresses habit entry logging for at_most measurable habits", () => {
    render(
      <SessionClosureCard
        prompt={{ taskId: null, habitId: "habit-3", durationMinutes: 25 }}
        task={null}
        habit={makeHabit({
          id: "habit-3",
          name: "Limit Coffee",
          habit_type: "measurable",
          target_type: "at_most",
          target_value: 1,
          unit: "cups",
        })}
        onMarkTaskDone={vi.fn()}
        onLogHabitEntry={vi.fn()}
        onStartTimer={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "+25 min" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Habit quantity")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Log" }),
    ).not.toBeInTheDocument();
  });
});
