import { describe, it, expect } from "vitest";
import {
  isTimeUnit,
  convertMinutesToHabitUnit,
  shouldDefaultAllowFocusTimer,
  resolveAllowFocusTimer,
} from "@/lib/utils/habit-focus";

describe("habit-focus helpers", () => {
  it("recognizes minute and hour units case-insensitively", () => {
    expect(isTimeUnit("min")).toBe(true);
    expect(isTimeUnit("Minutes")).toBe(true);
    expect(isTimeUnit(" hr ")).toBe(true);
    expect(isTimeUnit("hours")).toBe(true);
    expect(isTimeUnit("glasses")).toBe(false);
    expect(isTimeUnit("pages")).toBe(false);
    expect(isTimeUnit(null)).toBe(false);
    expect(isTimeUnit("")).toBe(false);
  });

  it("converts elapsed minutes to minute or hour habit units cleanly", () => {
    expect(convertMinutesToHabitUnit(25, "minutes")).toEqual({
      amount: 25,
      label: "+25 min",
    });
    expect(convertMinutesToHabitUnit(30, "hours")).toEqual({
      amount: 0.5,
      label: "+0.5 hr",
    });
    expect(convertMinutesToHabitUnit(60, "hr")).toEqual({
      amount: 1,
      label: "+1 hr",
    });
    expect(convertMinutesToHabitUnit(25, "pages")).toBeNull();
    expect(convertMinutesToHabitUnit(25, null)).toBeNull();
  });

  it("infers focus-timer default only for calendar-projected or at_least time-unit habits", () => {
    expect(
      shouldDefaultAllowFocusTimer({
        habit_type: "boolean",
        show_on_calendar: true,
      }),
    ).toBe(true);

    expect(
      shouldDefaultAllowFocusTimer({
        habit_type: "boolean",
        show_on_calendar: false,
      }),
    ).toBe(false);

    expect(
      shouldDefaultAllowFocusTimer({
        habit_type: "measurable",
        target_type: "at_least",
        unit: "minutes",
      }),
    ).toBe(true);

    expect(
      shouldDefaultAllowFocusTimer({
        habit_type: "measurable",
        target_type: "at_least",
        unit: "glasses",
      }),
    ).toBe(false);

    expect(
      shouldDefaultAllowFocusTimer({
        habit_type: "measurable",
        target_type: "at_most",
        unit: "minutes",
      }),
    ).toBe(false);
  });

  it("normalizes undefined allow_focus_timer via default heuristic while preserving explicit values", () => {
    expect(
      resolveAllowFocusTimer({
        allow_focus_timer: undefined,
        habit_type: "measurable",
        target_type: "at_least",
        unit: "minutes",
      }),
    ).toBe(true);
    expect(
      resolveAllowFocusTimer({
        allow_focus_timer: false,
        habit_type: "measurable",
        target_type: "at_least",
        unit: "minutes",
      }),
    ).toBe(false);
  });
});
