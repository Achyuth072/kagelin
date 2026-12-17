import { describe, it, expect, beforeEach } from "vitest";
import {
  getTaskUpdatesForGroup,
  isDropBlockedGroup,
  projectGroupTitle,
} from "@/lib/utils/task-dnd";
import { format, addDays } from "date-fns";
import type { Project } from "@/lib/types/task";

describe("getTaskUpdatesForGroup", () => {
  const today = new Date();
  const todayStr = format(today, "yyyy-MM-dd");
  const tomorrowStr = format(addDays(today, 1), "yyyy-MM-dd");
  const upcomingStr = format(addDays(today, 2), "yyyy-MM-dd");
  const projectsMap = new Map<string, Project>();

  beforeEach(() => {
    projectsMap.clear();
    projectsMap.set("p1", { id: "p1", name: "Work" } as unknown as Project);
  });

  it("should return correct updates for 'Today' (updating only do_date, preserving due_date)", () => {
    const updates = getTaskUpdatesForGroup("Today", projectsMap);
    expect(updates.do_date).toBe(todayStr);
    expect(updates.due_date).toBeUndefined();
    expect(updates.is_evening).toBeUndefined(); // Should NOT force false anymore
  });

  it("should return correct updates for 'Tomorrow' (updating only do_date, preserving due_date)", () => {
    const updates = getTaskUpdatesForGroup("Tomorrow", projectsMap);
    expect(updates.do_date).toBe(tomorrowStr);
    expect(updates.due_date).toBeUndefined();
    expect(updates.is_evening).toBeUndefined();
  });

  it("should return correct updates for 'Upcoming' (updating only do_date, preserving due_date)", () => {
    const updates = getTaskUpdatesForGroup("Upcoming", projectsMap);
    expect(updates.do_date).toBe(upcomingStr);
    expect(updates.due_date).toBeUndefined();
  });

  it("should return correct updates for 'No Date' (clearing only do_date, preserving due_date)", () => {
    const updates = getTaskUpdatesForGroup("No Date", projectsMap);
    expect(updates.do_date).toBeNull();
    expect(updates.due_date).toBeUndefined();
  });

  it("should NOT update date or evening for 'Overdue'", () => {
    const updates = getTaskUpdatesForGroup("Overdue", projectsMap);
    expect(updates.do_date).toBeUndefined();
    expect(updates.is_evening).toBeUndefined();
  });

  it("should update priority for 'High' but preserve evening", () => {
    const updates = getTaskUpdatesForGroup("High", projectsMap);
    expect(updates.priority).toBe(2);
    expect(updates.is_evening).toBeUndefined();
  });

  it("moves a task into the right one of two projects whose names can't be read", () => {
    const first = { id: "aaaaaa11-x", name: null } as unknown as Project;
    const second = { id: "bbbbbb22-x", name: null } as unknown as Project;
    projectsMap.set(first.id, first);
    projectsMap.set(second.id, second);

    const title = projectGroupTitle(second, second.id);

    expect(title).toBe("Can't be read · bbbbbb");
    expect(projectGroupTitle(first, first.id)).not.toBe(title);
    expect(getTaskUpdatesForGroup(title, projectsMap, "project")).toEqual({
      project_id: second.id,
    });
  });

  it("should update project_id for project name", () => {
    const updates = getTaskUpdatesForGroup("Work", projectsMap);
    expect(updates.project_id).toBe("p1");
    expect(updates.is_evening).toBeUndefined();
  });

  it("should set is_evening true for 'This Evening'", () => {
    const updates = getTaskUpdatesForGroup("This Evening", projectsMap);
    expect(updates.is_evening).toBe(true);
  });

  it("should set is_evening false for 'Active'", () => {
    const updates = getTaskUpdatesForGroup("Active", projectsMap);
    expect(updates.is_evening).toBe(false);
  });

  it("should set is_evening true for 'evening-section'", () => {
    const updates = getTaskUpdatesForGroup("evening-section", projectsMap);
    expect(updates.is_evening).toBe(true);
  });

  it("should set is_evening false for 'active-section'", () => {
    const updates = getTaskUpdatesForGroup("active-section", projectsMap);
    expect(updates.is_evening).toBe(false);
  });

  describe("isDropBlockedGroup", () => {
    it("blocks drops into Overdue and Needs Rescheduling when groupBy is date", () => {
      expect(isDropBlockedGroup("Overdue", "date")).toBe(true);
      expect(isDropBlockedGroup("overdue", "date")).toBe(true);
      expect(isDropBlockedGroup("Needs Rescheduling", "date")).toBe(true);
      expect(isDropBlockedGroup("needs rescheduling", "date")).toBe(true);
    });

    it("allows drops into non-overdue groups when groupBy is date", () => {
      expect(isDropBlockedGroup("Today", "date")).toBe(false);
      expect(isDropBlockedGroup("Tomorrow", "date")).toBe(false);
    });

    it("blocks Overdue when groupBy is undefined", () => {
      expect(isDropBlockedGroup("Overdue")).toBe(true);
    });

    it("does not block Overdue when grouped by priority or project", () => {
      expect(isDropBlockedGroup("Overdue", "priority")).toBe(false);
      expect(isDropBlockedGroup("Overdue", "project")).toBe(false);
    });
  });

  describe("with an explicit groupBy", () => {
    beforeEach(() => {
      projectsMap.set("p2", { id: "p2", name: "Today" } as unknown as Project);
    });

    it("maps a project named 'Today' to its project, not a date", () => {
      const updates = getTaskUpdatesForGroup("Today", projectsMap, "project");
      expect(updates.project_id).toBe("p2");
      expect(updates.do_date).toBeUndefined();
      expect(updates.due_date).toBeUndefined();
    });

    it("maps a project named 'This Evening' to its project, not is_evening", () => {
      projectsMap.set("p3", {
        id: "p3",
        name: "This Evening",
      } as unknown as Project);
      const updates = getTaskUpdatesForGroup(
        "This Evening",
        projectsMap,
        "project",
      );
      expect(updates.project_id).toBe("p3");
      expect(updates.is_evening).toBeUndefined();
    });

    it("falls back to the heuristic cascade when groupBy is omitted", () => {
      const updates = getTaskUpdatesForGroup("Today", projectsMap);
      expect(updates.do_date).toBe(todayStr);
      expect(updates.project_id).toBeUndefined();
    });
  });
});
