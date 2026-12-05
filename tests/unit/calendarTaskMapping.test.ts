import { describe, it, expect } from "vitest";
import { mapCalendarTaskToEvent } from "@/lib/hooks/useCalendarEvents";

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
