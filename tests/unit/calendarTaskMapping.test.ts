import { describe, it, expect } from "vitest";
import {
  mapCalendarTaskToEvent,
  projectHabitsToCalendarEvents,
} from "@/lib/hooks/useCalendarEvents";
import type { HabitWithEntries } from "@/lib/types/habit";

describe("mapCalendarTaskToEvent", () => {
  it("maps a task with only do_date to a 30-minute visual block", () => {
    const startIso = "2026-12-03T14:00:00.000Z";
    const event = mapCalendarTaskToEvent({
      id: "task-1",
      content: "Deep work",
      do_date: startIso,
      due_date: null,
      project_id: "proj-1",
      projects: { color: "#4A7C59" },
    });

    expect(event).not.toBeNull();
    expect(event?.id).toBe("task-1");
    expect(event?.title).toBe("Deep work");
    expect(event?.start.toISOString()).toBe(startIso);
    expect(event?.end.toISOString()).toBe("2026-12-03T14:30:00.000Z");
    expect(event?.allDay).toBe(false);
    expect(event?.category).toBe("task");
    expect(event?.color).toBe("#4A7C59");
  });

  it("prioritizes do_date over due_date when both are set", () => {
    const doIso = "2026-12-03T09:15:00.000Z";
    const dueIso = "2026-12-05T17:00:00.000Z";
    const event = mapCalendarTaskToEvent({
      id: "task-2",
      content: "Write spec",
      do_date: doIso,
      due_date: dueIso,
      project_id: null,
      projects: null,
    });

    expect(event).not.toBeNull();
    expect(event?.start.toISOString()).toBe(doIso);
    expect(event?.end.toISOString()).toBe("2026-12-03T09:45:00.000Z");
    expect(event?.color).toBe("hsl(var(--primary))");
  });

  it("falls back to due_date when do_date is null", () => {
    const dueIso = "2026-12-04T10:00:00.000Z";
    const event = mapCalendarTaskToEvent({
      id: "task-3",
      content: "Submit report",
      do_date: null,
      due_date: dueIso,
      project_id: "proj-2",
      projects: [{ color: "#B83B2A" }],
    });

    expect(event).not.toBeNull();
    expect(event?.start.toISOString()).toBe(dueIso);
    expect(event?.end.toISOString()).toBe("2026-12-04T10:30:00.000Z");
    expect(event?.color).toBe("#B83B2A");
  });

  it("returns null when neither do_date nor due_date is set", () => {
    const event = mapCalendarTaskToEvent({
      id: "task-4",
      content: "Unscheduled",
      do_date: null,
      due_date: null,
      project_id: null,
      projects: null,
    });

    expect(event).toBeNull();
  });

  it("maps a date-only do_date to a local all-day event without UTC shift", () => {
    const event = mapCalendarTaskToEvent({
      id: "task-5",
      content: "Date-only task",
      do_date: "2026-05-01",
      due_date: null,
      project_id: null,
      projects: null,
    });

    expect(event).not.toBeNull();
    expect(event?.allDay).toBe(true);
    expect(event?.start.getFullYear()).toBe(2026);
    expect(event?.start.getMonth()).toBe(4);
    expect(event?.start.getDate()).toBe(1);
    expect(event?.start.getHours()).toBe(0);
    expect(event?.end.getTime()).toBe(event?.start.getTime());
  });
});

function makeHabit(
  overrides: Partial<HabitWithEntries> = {},
): HabitWithEntries {
  return {
    id: "habit-1",
    user_id: "user-1",
    name: "Morning Walk",
    description: null,
    color: "#4A7C59",
    icon: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    archived_at: null,
    start_date: "2026-12-01",
    sort_order: 0,
    habit_type: "boolean",
    reminder_time: "08:30",
    reminder_days: 127,
    show_on_calendar: true,
    default_duration_minutes: null,
    entries: [],
    ...overrides,
  };
}

describe("projectHabitsToCalendarEvents", () => {
  it("projects opt-in habits with reminder_time onto matching reminder_days with 30-min default duration", () => {
    // 2026-12-14 is Monday (bit 1 = 2), 2026-12-15 is Tuesday (bit 2 = 4), 2026-12-16 is Wednesday (bit 3 = 8)
    const rangeStart = new Date(2026, 11, 14);
    const rangeEnd = new Date(2026, 11, 16);

    const events = projectHabitsToCalendarEvents(
      [
        makeHabit({
          id: "h-mon-wed",
          name: "Stretch",
          reminder_time: "07:15",
          reminder_days: (1 << 1) | (1 << 3), // Mon & Wed
          show_on_calendar: true,
          default_duration_minutes: null,
          entries: [
            {
              id: "e-1",
              habit_id: "h-mon-wed",
              date: "2026-12-14",
              value: 1,
              created_at: "2026-12-14T08:00:00.000Z",
            },
          ],
        }),
      ],
      rangeStart,
      rangeEnd,
    );

    expect(events).toHaveLength(2);
    expect(events[0].id).toBe("habit:h-mon-wed:2026-12-14");
    expect(events[0].title).toBe("Stretch");
    expect(events[0].category).toBe("habit");
    expect(events[0].allDay).toBe(false);
    expect(events[0].start.getHours()).toBe(7);
    expect(events[0].start.getMinutes()).toBe(15);
    expect(events[0].end.getTime() - events[0].start.getTime()).toBe(
      30 * 60 * 1000,
    );
    expect(events[0].metadata).toEqual({
      habitId: "h-mon-wed",
      date: "2026-12-14",
      isDone: true,
      isVirtualHabitBlock: true,
    });

    expect(events[1].id).toBe("habit:h-mon-wed:2026-12-16");
    expect(events[1].metadata?.isDone).toBe(false);
  });

  it("uses custom default_duration_minutes when set", () => {
    const day = new Date(2026, 11, 14);
    const events = projectHabitsToCalendarEvents(
      [makeHabit({ default_duration_minutes: 45 })],
      day,
      day,
    );

    expect(events).toHaveLength(1);
    expect(events[0].end.getTime() - events[0].start.getTime()).toBe(
      45 * 60 * 1000,
    );
  });

  it("excludes archived habits, opt-out habits, and habits without reminder_time", () => {
    const day = new Date(2026, 11, 14);
    const events = projectHabitsToCalendarEvents(
      [
        makeHabit({ id: "archived", archived_at: "2026-12-10T00:00:00.000Z" }),
        makeHabit({ id: "opt-out", show_on_calendar: false }),
        makeHabit({ id: "no-time", reminder_time: null }),
      ],
      day,
      day,
    );

    expect(events).toHaveLength(0);
  });
});
