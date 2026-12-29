import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import {
  mockStore,
  STORAGE_KEY,
  stripDemoData,
  createSeededRandom,
  DEMO_TUTORIAL_PROJECT_ID,
} from "@/lib/mock/mock-store";
import { REPO_URL } from "@/lib/links";
import type { Task } from "@/lib/types/task";
import { ENTRY_VALUE_SKIPPED, type HabitEntry } from "@/lib/types/habit";

vi.mock("@/lib/errors/diagnostics", () => ({
  recordDiagnosticError: vi.fn(),
}));

const seededReset = () => mockStore.reset(createSeededRandom(1));

const makeEntries = (count: number): HabitEntry[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `entry-${i}`,
    habit_id: "habit-1",
    date: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
    value: 1,
    created_at: new Date().toISOString(),
  }));

describe("MockStore (Guest Mode Data)", () => {
  beforeEach(() => {
    localStorage.clear();
    mockStore.clearData();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("should initialize with empty data when cleared", () => {
    const tasks = mockStore.getTasks();
    expect(tasks).toEqual([]);
  });

  it("should add a task and persist to localStorage", () => {
    const newTask = mockStore.addTask({
      content: "Test Task",
      project_id: null,
      parent_id: null,
      description: null,
      priority: 4,
      due_date: null,
      do_date: null,
      is_evening: false,
      is_completed: false,
      completed_at: null,
      day_order: 0,
      recurrence: null,
      google_event_id: null,
      google_etag: null,
    });

    expect(newTask.id).toBeDefined();
    expect(mockStore.getTasks()).toHaveLength(1);
    expect(mockStore.getTasks()[0].content).toBe("Test Task");

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    expect(stored.tasks).toHaveLength(1);
    expect(stored.tasks[0].content).toBe("Test Task");
  });

  it("should update a task correctly", () => {
    const task = mockStore.addTask({
      content: "Original Content",
      project_id: null,
      parent_id: null,
      description: null,
      priority: 4,
      due_date: null,
      do_date: null,
      is_evening: false,
      is_completed: false,
      completed_at: null,
      day_order: 0,
      recurrence: null,
      google_event_id: null,
      google_etag: null,
    });

    const updated = mockStore.updateTask(task.id, {
      content: "Updated Content",
    });

    expect(updated).not.toBeNull();
    expect(updated?.content).toBe("Updated Content");
    expect(mockStore.getTask(task.id)?.content).toBe("Updated Content");

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    expect(stored.tasks[0].content).toBe("Updated Content");
  });

  it("should return null when updating a non-existent task", () => {
    const result = mockStore.updateTask("non-existent-id", {
      content: "New Content",
    });
    expect(result).toBeNull();
  });

  it("should seed a recurring task Series in initial data", () => {
    seededReset();

    const seriesTasks = mockStore
      .getTasks()
      .filter((t) => t.recurring_series_id !== null);

    expect(seriesTasks.length).toBeGreaterThanOrEqual(2);
    const seriesIds = new Set(seriesTasks.map((t) => t.recurring_series_id));
    expect(seriesIds.size).toBe(1);

    expect(seriesTasks.some((t) => t.is_completed)).toBe(true);
    expect(seriesTasks.some((t) => !t.is_completed)).toBe(true);
    expect(seriesTasks.every((t) => t.recurrence !== null)).toBe(true);
  });

  it("recognizes seeded habit and task ids as seed ids, and survives a reload", () => {
    seededReset();

    const seedHabitId = mockStore.getHabits()[0].id;
    const seedTaskId = mockStore.getTasks()[0].id;
    expect(mockStore.isSeedId(seedHabitId)).toBe(true);
    expect(mockStore.isSeedId(seedTaskId)).toBe(true);
    expect(mockStore.isSeedId("user-created-id")).toBe(false);

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    expect(stored.seed_ids).toEqual(
      expect.arrayContaining([seedHabitId, seedTaskId]),
    );
  });

  it("seeds Meet Kagelin as the only open tasks, in the order Home lists them", () => {
    seededReset();

    const open = mockStore
      .getTasks()
      .filter((t) => !t.is_completed && !t.parent_id);
    for (const task of open) {
      expect(task.project_id).toBe(DEMO_TUTORIAL_PROJECT_ID);
      expect(mockStore.isSeedId(task.id)).toBe(true);
    }
    expect(
      mockStore.getProjects().find((p) => p.id === DEMO_TUTORIAL_PROJECT_ID)
        ?.name,
    ).toBe("Meet Kagelin");

    // Home's default date sort: do_date || due_date ascending, undated last.
    const when = (t: Task) => {
      const date = t.do_date || t.due_date;
      return date ? Date.parse(date) : Infinity;
    };
    const homeOrder = [...open]
      .sort((a, b) => when(a) - when(b))
      .map((t) => t.content);
    expect(homeOrder).toEqual([
      "Add a task (N or +)",
      "Open Search (Ctrl+K)",
      "See shortcuts (?)",
      "Break into steps",
      "Focus on this task",
      "Tick off a habit",
      "Open Notes (7)",
      "Plan your week",
      "Call the dentist",
      "See all features",
    ]);
  });

  it("shows a feature in each Meet Kagelin step that needs one", () => {
    seededReset();
    const tasks = mockStore.getTasks();
    const open = (content: string) =>
      tasks.find((t) => t.content === content && !t.is_completed)!;
    const today = new Date().toDateString();

    const steps = open("Break into steps");
    expect(tasks.filter((t) => t.parent_id === steps.id)).toHaveLength(2);

    const weekly = open("Plan your week");
    expect(weekly.recurrence).toEqual({ freq: "WEEKLY", interval: 1 });
    expect(
      tasks.some(
        (t) =>
          t.recurring_series_id === weekly.recurring_series_id &&
          t.is_completed,
      ),
    ).toBe(true);

    // A due time puts it on the Calendar; the other steps stay off it.
    const timed = open("Call the dentist");
    expect(new Date(timed.due_date!).toDateString()).toBe(today);
    expect(new Date(timed.due_date!).getHours()).toBe(15);
    expect(open("Add a task (N or +)").due_date).toBeNull();

    const features = open("See all features");
    expect(features.due_date).toBeNull();
    expect(features.do_date).toBeNull();
    expect(features.description).toContain(
      `${REPO_URL}/blob/main/docs/features.md`,
    );
  });

  it("seeds one upcoming event, with a location, next to the tutorial", () => {
    seededReset();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const upcoming = mockStore
      .getEvents()
      .filter((e) => new Date(e.start_time) >= startOfToday);

    expect(upcoming.map((e) => e.title)).toEqual(["Lunch with Sam"]);
    expect(new Date(upcoming[0].start_time).toDateString()).toBe(
      new Date().toDateString(),
    );
    expect(upcoming[0].location).toBeTruthy();
  });

  it("keeps finished demo work off the Calendar, which shows only Meet Kagelin and events", () => {
    seededReset();

    const dated = mockStore
      .getTasks()
      .filter((t) => t.due_date && t.project_id !== DEMO_TUTORIAL_PROJECT_ID);

    expect(dated).toEqual([]);
  });

  it("seeds habits that each show a habit feature, with today left to tick", () => {
    seededReset();

    const habits = mockStore.getHabits();
    expect(habits.map((h) => h.name)).toEqual([
      "Drink Water",
      "Read",
      "Walk",
      "Stretch",
      "Call Family",
      "Sleep by 23:00",
    ]);
    const byName = (name: string) => habits.find((h) => h.name === name)!;
    expect(byName("Drink Water").habit_type).toBe("measurable");
    expect(byName("Walk").frequency_count).toBe(5);
    expect(byName("Walk").frequency_days).toBe(7);
    expect(byName("Stretch").frequency_days).toBe(2);
    expect(byName("Call Family").frequency_days).toBe(7);

    // Daily habits show a streak, which today's empty box would otherwise hide.
    const readDays = new Set(
      mockStore.getHabitEntries(byName("Read").id).map((e) => e.date),
    );
    for (let d = 1; d <= 7; d++) {
      const day = new Date();
      day.setDate(day.getDate() - d);
      expect(readDays.has(day.toISOString().split("T")[0])).toBe(true);
    }

    const today = new Date().toISOString().split("T")[0];
    for (const habit of habits) {
      expect(
        mockStore.getHabitEntries(habit.id).map((e) => e.date),
      ).not.toContain(today);
    }
  });

  it("keeps a year of completed history for Stats and the heatmap", () => {
    seededReset();

    const yearAgo = new Date();
    yearAgo.setDate(yearAgo.getDate() - 300);
    const completed = mockStore.getTasks().filter((t) => t.is_completed);

    expect(completed.length).toBeGreaterThan(400);
    expect(completed.some((t) => new Date(t.completed_at!) < yearAgo)).toBe(
      true,
    );
  });

  it("names ⌘K in the Search tutorial task on a Mac", () => {
    const platform = vi
      .spyOn(navigator, "platform", "get")
      .mockReturnValue("MacIntel");
    try {
      seededReset();
    } finally {
      platform.mockRestore();
    }

    expect(
      mockStore.getTasks().some((t) => t.content === "Open Search (⌘K)"),
    ).toBe(true);
  });

  it("seeds skipped days across several demo habits", () => {
    seededReset();

    const habitsWithSkips = mockStore
      .getHabits()
      .filter((h) =>
        mockStore
          .getHabitEntries(h.id)
          .some((e) => e.value === ENTRY_VALUE_SKIPPED),
      );
    expect(habitsWithSkips.length).toBeGreaterThanOrEqual(3);
  });

  it("marks seeded projects and events as demo items too", () => {
    seededReset();

    for (const project of mockStore.getProjects()) {
      expect(mockStore.isSeedId(project.id)).toBe(true);
    }
    const events = mockStore.getEvents();
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(mockStore.isSeedId(event.id)).toBe(true);
    }
  });

  it("has no seed ids after clearData or restoreBackup — those aren't demo content", () => {
    seededReset();
    mockStore.clearData();
    expect(mockStore.isSeedId("anything")).toBe(false);
  });

  it("reports Demo mode while a seeded item remains, and leaves it once cleared", () => {
    seededReset();
    expect(mockStore.isInDemoMode()).toBe(true);

    mockStore.clearData();
    expect(mockStore.isInDemoMode()).toBe(false);
  });

  it("exits Demo mode once every seeded item has been deleted individually", () => {
    seededReset();
    expect(mockStore.isInDemoMode()).toBe(true);

    for (const task of mockStore.getTasks()) mockStore.deleteTask(task.id);
    for (const habit of mockStore.getHabits()) mockStore.deleteHabit(habit.id);
    for (const project of mockStore.getProjects())
      mockStore.deleteProject(project.id);
    for (const event of mockStore.getEvents()) mockStore.deleteEvent(event.id);

    expect(mockStore.isInDemoMode()).toBe(false);
  }, 15000);

  it("propagates the seed exemption to a new occurrence spawned from a seeded recurring series", () => {
    seededReset();
    const seedSeriesId = mockStore
      .getTasks()
      .find((t) => t.recurring_series_id !== null)?.recurring_series_id;
    if (!seedSeriesId) throw new Error("expected a seeded recurring series");

    const nextOccurrence = mockStore.addTask({
      content: "Weekly Review",
      recurring_series_id: seedSeriesId,
      recurrence: { freq: "WEEKLY", interval: 1 },
      is_completed: false,
    });

    expect(mockStore.isSeedId(nextOccurrence.id)).toBe(true);
  });

  it("does not exempt a new occurrence of a series the guest created themselves", () => {
    seededReset();
    const ownSeriesId = "user-series-1";
    const firstOwn = mockStore.addTask({
      content: "My recurring task",
      recurring_series_id: ownSeriesId,
      is_completed: false,
    });
    expect(mockStore.isSeedId(firstOwn.id)).toBe(false);

    const nextOwn = mockStore.addTask({
      content: "My recurring task",
      recurring_series_id: ownSeriesId,
      is_completed: false,
    });
    expect(mockStore.isSeedId(nextOwn.id)).toBe(false);
  });

  it("stores and returns question, reminder_time, reminder_days on habits", () => {
    const habit = mockStore.addHabit({
      name: "Meditation",
      description: null,
      color: "#4B6CB7",
      icon: null,
      start_date: null,
      archived_at: null,
      question: "Did you meditate today?",
      reminder_time: "07:00",
      reminder_days: 62,
    });

    expect(habit.question).toBe("Did you meditate today?");
    expect(habit.reminder_time).toBe("07:00");
    expect(habit.reminder_days).toBe(62);

    const fetched = mockStore.getHabits().find((h) => h.id === habit.id);
    expect(fetched?.question).toBe("Did you meditate today?");
    expect(fetched?.reminder_time).toBe("07:00");
    expect(fetched?.reminder_days).toBe(62);

    const updated = mockStore.updateHabit(habit.id, {
      question: "Updated meditation prompt?",
      reminder_time: "07:15",
      reminder_days: 127,
    });
    expect(updated?.question).toBe("Updated meditation prompt?");
    expect(updated?.reminder_time).toBe("07:15");
    expect(updated?.reminder_days).toBe(127);
  });

  it("defaults reminder_days to 127 when not provided", () => {
    const habit = mockStore.addHabit({
      name: "Journal",
      description: null,
      color: "#4B6CB7",
      icon: null,
      start_date: null,
      archived_at: null,
    });

    expect(habit.reminder_days).toBe(127);
  });

  it("stores and returns notes on habit entries", () => {
    const habit = mockStore.addHabit({
      name: "Read",
      description: null,
      color: "#4B6CB7",
      icon: null,
      start_date: null,
      archived_at: null,
    });

    const entry = mockStore.setHabitEntry(
      habit.id,
      "2026-09-03",
      1,
      "Finished chapter 4",
    );
    expect(entry?.notes).toBe("Finished chapter 4");

    const fetched = mockStore.getHabitEntries(habit.id);
    expect(fetched).toHaveLength(1);
    expect(fetched[0].notes).toBe("Finished chapter 4");
  });

  it("handles value = -2 (skip) in entries without breaking queries or streak", async () => {
    const { getCurrentStreak } = await import("@/lib/utils/habit-streak");

    const habit = mockStore.addHabit({
      name: "Workout",
      description: null,
      color: "#4B6CB7",
      icon: null,
      start_date: "2026-09-01",
      archived_at: null,
      habit_type: "boolean",
      frequency_count: 1,
      frequency_period: "day",
    });

    mockStore.setHabitEntry(habit.id, "2026-09-01", 1);
    const skipEntry = mockStore.setHabitEntry(
      habit.id,
      "2026-09-02",
      -2,
      "Rest day",
    );
    mockStore.setHabitEntry(habit.id, "2026-09-03", 1);

    expect(skipEntry?.value).toBe(-2);
    expect(skipEntry?.notes).toBe("Rest day");

    const entries = mockStore.getHabitEntries(habit.id);
    expect(entries).toHaveLength(3);
    expect(entries.some((e) => e.value === ENTRY_VALUE_SKIPPED)).toBe(true);

    const streak = getCurrentStreak(
      habit,
      entries,
      new Date("2026-09-03T12:00:00Z"),
    );
    expect(streak).toBe(3);

    mockStore.clearHabitEntry(habit.id, "2026-09-02");
    expect(mockStore.getHabitEntries(habit.id)).toHaveLength(2);
  });

  it("stores an explicit not-done (0) entry for a boolean habit, like the cloud upsert", () => {
    const habit = mockStore.addHabit({
      name: "Workout",
      description: null,
      color: "#4B6CB7",
      icon: null,
      start_date: null,
      archived_at: null,
    });

    const entry = mockStore.setHabitEntry(habit.id, "2026-09-01", 0);
    expect(entry?.value).toBe(0);
    expect(mockStore.getHabitEntries(habit.id)).toHaveLength(1);
  });

  it("persists an explicit 0 log for a measurable habit instead of clearing it", () => {
    const habit = mockStore.addHabit({
      name: "Cigarettes",
      description: null,
      color: "#4B6CB7",
      icon: null,
      start_date: null,
      archived_at: null,
      habit_type: "measurable",
      target_type: "at_most",
      target_value: 0,
      unit: "cigarettes",
    });

    const entry = mockStore.setHabitEntry(habit.id, "2026-09-01", 0);
    expect(entry).not.toBeNull();
    expect(entry?.value).toBe(0);
    expect(mockStore.getHabitEntries(habit.id)).toHaveLength(1);
  });
});

// See docs/adr/0014-demo-data-stripped-on-signup-migration.md.
describe("stripDemoData", () => {
  const readGuestData = () =>
    JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") as Parameters<
      typeof stripDemoData
    >[0];

  beforeEach(() => {
    localStorage.clear();
    mockStore.clearData();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("removes demo tasks and habits while keeping the guest's own", () => {
    seededReset();
    const own = mockStore.addTask({
      content: "My own task",
      is_completed: false,
    });

    const stripped = stripDemoData(readGuestData());

    expect(stripped.tasks.map((t) => t.id)).toEqual([own.id]);
    expect(stripped.habits).toEqual([]);
    expect(stripped.events).toEqual([]);
    expect(stripped.labels).toEqual([]);
    expect(stripped.task_labels).toEqual([]);
    expect(stripped.seed_ids).toEqual([]);
  });

  it("keeps a demo label attached to the guest's own task, and drops unused demo labels", () => {
    seededReset();
    const own = mockStore.addTask({
      content: "My own task",
      is_completed: false,
    });
    const demoLabelId = mockStore.getLabels()[0].id;
    mockStore.upsertTaskLabels([{ task_id: own.id, label_id: demoLabelId }]);

    const stripped = stripDemoData(readGuestData());

    expect(stripped.labels?.map((l) => l.id)).toEqual([demoLabelId]);
    expect(stripped.task_labels?.map((tl) => tl.task_id)).toEqual([own.id]);
  });

  it("cascades to habit entries and focus logs, so no fabricated history survives, but the guest's own survives with it", () => {
    seededReset();
    const ownTask = mockStore.addTask({
      content: "My own task",
      is_completed: false,
    });
    const ownTaskLog = mockStore.addFocusLog({
      user_id: "guest",
      task_id: ownTask.id,
      start_time: new Date().toISOString(),
      end_time: new Date().toISOString(),
      duration_seconds: 600,
    });
    const untetheredLog = mockStore.addFocusLog({
      user_id: "guest",
      task_id: null,
      start_time: new Date().toISOString(),
      end_time: new Date().toISOString(),
      duration_seconds: 300,
    });
    const ownHabit = mockStore.addHabit({
      name: "My own habit",
      description: null,
      color: "#000000",
      icon: null,
      start_date: null,
      archived_at: null,
    });
    const ownEntry = mockStore.setHabitEntry(ownHabit.id, "2026-01-01", 1);
    if (!ownEntry) throw new Error("expected setHabitEntry to create an entry");

    const raw = readGuestData();
    expect(raw.habit_entries.length).toBeGreaterThan(1);
    expect(raw.focus_logs.some((l) => l.task_id !== null)).toBe(true);

    const stripped = stripDemoData(raw);

    expect(stripped.habit_entries.map((e) => e.id)).toEqual([ownEntry.id]);
    expect(stripped.focus_logs.map((l) => l.id).sort()).toEqual(
      [ownTaskLog.id, untetheredLog.id].sort(),
    );
  });

  it("keeps a demo project that still holds the guest's own task, and drops the rest", () => {
    seededReset();
    const demoProjectId = mockStore.getProjects()[0].id;
    mockStore.addTask({
      content: "My own task",
      project_id: demoProjectId,
      is_completed: false,
    });

    const stripped = stripDemoData(readGuestData());

    expect(stripped.projects.map((p) => p.id)).toEqual([demoProjectId]);
  });

  it("leaves a blob with no demo items untouched", () => {
    mockStore.clearData();
    const own = mockStore.addTask({
      content: "My own task",
      is_completed: false,
    });

    const stripped = stripDemoData(readGuestData());

    expect(stripped.tasks.map((t) => t.id)).toEqual([own.id]);
  });
});

// Loop imports write thousands of entries: per-entry saves are quadratic, and a swallowed quota error loses data.
describe("MockStore bulk habit entry writes", () => {
  beforeEach(() => {
    localStorage.clear();
    mockStore.clearData();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("persists a bulk insert with a single write", () => {
    const setItem = vi.spyOn(localStorage, "setItem");
    setItem.mockClear();
    mockStore.addHabitEntries(makeEntries(2033));

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(mockStore.getHabitEntries()).toHaveLength(2033);
  });

  it("round-trips a bulk insert through localStorage", () => {
    mockStore.addHabitEntries(makeEntries(500));

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    expect(stored.habit_entries).toHaveLength(500);
  });

  it("throws instead of silently losing data when storage is full", () => {
    vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
      throw new DOMException("exceeded the quota", "QuotaExceededError");
    });

    expect(() => mockStore.addHabitEntries(makeEntries(10))).toThrow(
      /storage/i,
    );
  });

  // Only the uhabits import reports its own failures; this covers the other ~30 guest write sites.
  it("reports a failed write to diagnostics", () => {
    vi.mocked(recordDiagnosticError).mockClear();
    vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
      throw new DOMException("exceeded the quota", "QuotaExceededError");
    });

    expect(() => mockStore.addHabitEntries(makeEntries(10))).toThrow();

    expect(recordDiagnosticError).toHaveBeenCalledOnce();
    const [reported] = vi.mocked(recordDiagnosticError).mock.calls[0];
    expect((reported as DOMException).name).toBe("QuotaExceededError");
  });
});

describe("MockStore lazy initialization", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("does not read or write localStorage when imported, and seeds lazily on first read", async () => {
    localStorage.clear();
    const getItem = vi.spyOn(localStorage, "getItem");
    const setItem = vi.spyOn(localStorage, "setItem");

    vi.resetModules();
    const { mockStore: freshStore, STORAGE_KEY: key } =
      await import("@/lib/mock/mock-store");

    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBeNull();

    const tasks = freshStore.getTasks();
    expect(tasks.length).toBeGreaterThan(0);
    expect(setItem).toHaveBeenCalledWith(key, expect.any(String));
  });
});

describe("MockStore label plumbing", () => {
  beforeEach(() => {
    localStorage.clear();
    mockStore.clearData();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("addLabel defaults color to #D0BCFF and is idempotent on id", () => {
    const first = mockStore.addLabel({ id: "lbl-1", name: "urgent" });
    expect(first.id).toBe("lbl-1");
    expect(first.user_id).toBe("guest");
    expect(first.name).toBe("urgent");
    expect(first.color).toBe("#D0BCFF");

    const second = mockStore.addLabel({
      id: "lbl-1",
      name: "duplicate",
      color: "#FFFFFF",
    });
    expect(second).toEqual(first);
    expect(mockStore.getLabels()).toHaveLength(1);
  });

  it("upsertTaskLabels deduplicates on (task_id, label_id)", () => {
    mockStore.upsertTaskLabels([
      { task_id: "t-1", label_id: "lbl-1" },
      { task_id: "t-1", label_id: "lbl-1" },
      { task_id: "t-1", label_id: "lbl-2" },
    ]);
    mockStore.upsertTaskLabels([{ task_id: "t-1", label_id: "lbl-2" }]);

    const links = mockStore.getTaskLabels();
    expect(links).toHaveLength(2);
    expect(links.map((l) => `${l.task_id}:${l.label_id}`)).toEqual([
      "t-1:lbl-1",
      "t-1:lbl-2",
    ]);
  });

  it("deleteTask prunes orphaned task_labels rows", () => {
    const task = mockStore.addTask({
      content: "Labeled task",
      is_completed: false,
    });
    const otherTask = mockStore.addTask({
      content: "Other task",
      is_completed: false,
    });

    mockStore.upsertTaskLabels([
      { task_id: task.id, label_id: "lbl-1" },
      { task_id: otherTask.id, label_id: "lbl-1" },
    ]);

    expect(mockStore.deleteTask(task.id)).toBe(true);
    expect(mockStore.getTaskLabels()).toEqual([
      expect.objectContaining({ task_id: otherTask.id, label_id: "lbl-1" }),
    ]);
  });
});
