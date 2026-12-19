import { describe, it, expect } from "vitest";
import { parseEventInput } from "@/lib/utils/nlp-event";

describe("parseEventInput", () => {
  const refDate = new Date("2026-03-26T09:00:00Z"); // Fixed reference date for testing

  it('parses title and time correctly from "Lunch at 1pm tomorrow"', () => {
    const result = parseEventInput("Lunch at 1pm tomorrow", refDate);
    expect(result.title).toBe("Lunch");
    expect(result.allDay).toBe(false);
    // 1pm local time
    expect(result.start?.getHours()).toBe(13);
    // Default 1 hour duration
    expect(result.end?.getHours()).toBe(14);
  });

  it('parses explicit time range from "Meeting 2-4pm"', () => {
    const result = parseEventInput("Meeting 2-4pm", refDate);
    expect(result.title).toBe("Meeting");
    expect(result.allDay).toBe(false);
    expect(result.start?.getHours()).toBe(14); // 2pm
    expect(result.end?.getHours()).toBe(16); // 4pm
  });

  it('detects all-day events correctly from "Birthday on March 15"', () => {
    const result = parseEventInput("Birthday on March 15", refDate);
    expect(result.title).toBe("Birthday");
    expect(result.allDay).toBe(true);
    expect(result.start?.getMonth()).toBe(2); // March
    expect(result.start?.getDate()).toBe(15);
  });

  it("returns text as title when no date is found", () => {
    const result = parseEventInput("Go to the gym", refDate);
    expect(result.title).toBe("Go to the gym");
    expect(result.start).toBeUndefined();
    expect(result.end).toBeUndefined();
  });

  it("handles empty input gracefully", () => {
    const result = parseEventInput("", refDate);
    expect(result.title).toBe("");
    expect(result.start).toBeUndefined();
    expect(result.end).toBeUndefined();
    expect(result.tokens).toEqual([]);
  });

  it("applies standalone duration when chrono parses only a start time", () => {
    const result = parseEventInput(
      "Design review tomorrow at 2pm for 45m",
      refDate,
    );
    expect(result.title).toBe("Design review");
    expect(result.allDay).toBe(false);
    expect(result.start?.getHours()).toBe(14);
    expect(result.durationMinutes).toBe(45);
    expect(result.end!.getTime() - result.start!.getTime()).toBe(45 * 60_000);
    expect(result.tokens.map((t) => t.kind)).toEqual(
      expect.arrayContaining(["date", "duration"]),
    );
  });

  it("supports compact duration shorthand like 1h30m", () => {
    const result = parseEventInput("Workshop 10am 1h30m", refDate);
    expect(result.title).toBe("Workshop");
    expect(result.durationMinutes).toBe(90);
    expect(result.end!.getTime() - result.start!.getTime()).toBe(90 * 60_000);
  });

  it("lets explicit chrono ranges win over standalone duration", () => {
    const result = parseEventInput("Offsite 2-4pm for 30m", refDate);
    expect(result.title).toBe("Offsite for 30m");
    expect(result.start?.getHours()).toBe(14);
    expect(result.end?.getHours()).toBe(16);
    expect(result.durationMinutes).toBeUndefined();
    expect(result.tokens.some((t) => t.kind === "duration")).toBe(false);
  });

  it("ignores standalone duration for end time when event is all-day", () => {
    const result = parseEventInput("Conference on March 15 for 30m", refDate);
    expect(result.allDay).toBe(true);
    expect(result.durationMinutes).toBeUndefined();
    expect(result.tokens.some((t) => t.kind === "duration")).toBe(false);
    expect(result.end!.getTime() - result.start!.getTime()).toBe(3600_000);
  });

  it("parses recurrence phrases into RFC 5545 RRULE with honest chip copy", () => {
    const result = parseEventInput("Team sync weekly at 10am", refDate);
    expect(result.title).toBe("Team sync");
    expect(result.recurrenceRule).toBe("RRULE:FREQ=WEEKLY");
    expect(result.recurrenceLabel).toBe("Weekly");
    const recToken = result.tokens.find((t) => t.kind === "recurrence");
    expect(recToken?.label).toBe("Repeats: Weekly · rule saved");
  });

  it("parses every 2 weeks and every monday recurrence phrases", () => {
    const biweekly = parseEventInput("1:1 every 2 weeks", refDate);
    expect(biweekly.recurrenceRule).toBe("RRULE:FREQ=WEEKLY;INTERVAL=2");

    const monday = parseEventInput("Standup every monday 9am", refDate);
    expect(monday.recurrenceRule).toBe("RRULE:FREQ=WEEKLY;BYDAY=MO");
    expect(monday.start?.getHours()).toBe(9);
  });

  it("respects backslash escapes and strips leading backslashes from title", () => {
    const result = parseEventInput(
      "Plan \\weekly retro \\30m \\tomorrow",
      refDate,
    );
    expect(result.title).toBe("Plan weekly retro 30m tomorrow");
    expect(result.start).toBeUndefined();
    expect(result.durationMinutes).toBeUndefined();
    expect(result.recurrenceRule).toBeUndefined();
    expect(result.tokens).toEqual([]);
  });

  it("preserves dismissed tokens verbatim in the title and omits their fields", () => {
    const initial = parseEventInput("Sync weekly tomorrow 2pm", refDate);
    const recToken = initial.tokens.find((t) => t.kind === "recurrence")!;
    const dismissed = parseEventInput("Sync weekly tomorrow 2pm", refDate, {
      dismissedKeys: [recToken.key],
    });
    expect(dismissed.recurrenceRule).toBeUndefined();
    expect(dismissed.tokens.some((t) => t.kind === "recurrence")).toBe(false);
    expect(dismissed.title).toContain("weekly");
  });
});
