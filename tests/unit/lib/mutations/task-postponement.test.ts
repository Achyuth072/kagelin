import { beforeEach, describe, expect, it } from "vitest";
import { taskMutations } from "@/lib/mutations/task";
import { mockStore } from "@/lib/mock/mock-store";

describe("taskMutations postponement tracking (Guest mode)", () => {
  beforeEach(() => {
    localStorage.setItem("kanso_guest_mode", "true");
    mockStore.clearData();
  });

  it("increments postpone_count and stamps original_do_date once on forward do_date moves, and restores on explicit Undo", async () => {
    const [created] = mockStore.addTasks([
      { content: "Prepare deck", do_date: null },
    ]);
    expect(created.postpone_count).toBe(0);
    expect(created.original_do_date).toBeNull();

    // First-time scheduling (null -> date) does not count
    const scheduled = await taskMutations.update({
      id: created.id,
      do_date: "2026-12-17",
    });
    expect(scheduled.postpone_count).toBe(0);
    expect(scheduled.original_do_date).toBeNull();

    // Same-day time/evening change does not count
    const sameDayEvening = new Date(2026, 11, 17, 18, 0, 0).toISOString();
    const sameDay = await taskMutations.update({
      id: created.id,
      do_date: sameDayEvening,
      is_evening: true,
    });
    expect(sameDay.postpone_count).toBe(0);
    expect(sameDay.original_do_date).toBeNull();

    // First forward move (17 -> 18) increments to 1 and stamps original_do_date
    const moved1 = await taskMutations.update({
      id: created.id,
      do_date: "2026-12-18",
      is_evening: false,
    });
    expect(moved1.postpone_count).toBe(1);
    expect(moved1.original_do_date).toBe("2026-12-17");

    // Second forward move (18 -> 20) increments to 2 and preserves original_do_date
    const moved2 = await taskMutations.update({
      id: created.id,
      do_date: "2026-12-20",
    });
    expect(moved2.postpone_count).toBe(2);
    expect(moved2.original_do_date).toBe("2026-12-17");

    // Moving earlier (20 -> 19) does not change postpone_count
    const movedEarlier = await taskMutations.update({
      id: created.id,
      do_date: "2026-12-19",
    });
    expect(movedEarlier.postpone_count).toBe(2);
    expect(movedEarlier.original_do_date).toBe("2026-12-17");

    // Explicit Undo restores prior postpone_count and original_do_date
    const undone = await taskMutations.update({
      id: created.id,
      do_date: "2026-12-17",
      postpone_count: 0,
      original_do_date: null,
    });
    expect(undone.do_date).toBe("2026-12-17");
    expect(undone.postpone_count).toBe(0);
    expect(undone.original_do_date).toBeNull();
  });

  it("tracks per-task postponement in batchUpdate when rolling expired do_dates forward", async () => {
    const [expired, unscheduled] = mockStore.addTasks([
      { content: "Expired task", do_date: "2026-12-15" },
      { content: "Unscheduled task", do_date: null, due_date: "2026-12-15" },
    ]);

    await taskMutations.batchUpdate({
      ids: [expired.id, unscheduled.id],
      updates: { do_date: "2026-12-17" },
    });

    const updatedExpired = mockStore.getTask(expired.id)!;
    const updatedUnscheduled = mockStore.getTask(unscheduled.id)!;

    expect(updatedExpired.postpone_count).toBe(1);
    expect(updatedExpired.original_do_date).toBe("2026-12-15");

    expect(updatedUnscheduled.postpone_count).toBe(0);
    expect(updatedUnscheduled.original_do_date).toBeNull();
  });
});
