import { describe, expect, it } from "vitest";
import {
  findEscapedRanges,
  formatDurationCompact,
  getBackspaceDismissKey,
  maskRanges,
  parseDurationToken,
  parseRecurrencePhrase,
  parseTimeOfDay,
  stripEscapes,
  stripSpans,
} from "@/lib/utils/nlp-shared";

describe("nlp-shared escaping & masking", () => {
  it("finds backslash-escaped token ranges and masks them with spaces", () => {
    const input = "Review \\#4 and \\@home \\tomorrow \\p1 now";
    const ranges = findEscapedRanges(input);

    expect(ranges.map((r) => input.slice(r.start, r.end))).toEqual([
      "\\#4",
      "\\@home",
      "\\tomorrow",
      "\\p1",
    ]);

    const masked = maskRanges(input, ranges);
    expect(masked.length).toBe(input.length);
    expect(masked).not.toContain("#4");
    expect(masked).not.toContain("@home");
    expect(masked).not.toContain("tomorrow");
    expect(masked).not.toContain("p1");
    expect(masked.slice(0, 7)).toBe("Review ");
  });

  it("strips only the leading escape backslash on submit", () => {
    expect(stripEscapes("Review \\#4 and \\@home \\tomorrow \\p1")).toBe(
      "Review #4 and @home tomorrow p1",
    );
    expect(stripEscapes("Keep plain text")).toBe("Keep plain text");
    expect(stripEscapes("Keep trailing \\")).toBe("Keep trailing \\");
  });

  it("leaves URLs and emails unescaped and preserves indices when masking", () => {
    const input = "Check https://x.com#sec or foo@bar.com tomorrow";
    const ranges = findEscapedRanges(input);
    expect(ranges).toEqual([]);
    expect(stripEscapes(input)).toBe(input);
  });
});

describe("nlp-shared stripSpans", () => {
  it("strips active spans and only adjacent dangling prepositions", () => {
    const input = "Work on deck tomorrow";
    const start = input.indexOf("tomorrow");
    expect(stripSpans(input, [{ start, end: start + "tomorrow".length }])).toBe(
      "Work on deck",
    );
  });

  it("cleans dangling trigger prepositions immediately before a stripped span", () => {
    const input = "Finish report by Friday";
    const start = input.indexOf("Friday");
    expect(
      stripSpans(input, [
        { start, end: start + "Friday".length, cleanPreposition: true },
      ]),
    ).toBe("Finish report");

    const workOnInput = "Work on tomorrow deck";
    const wStart = workOnInput.indexOf("tomorrow");
    expect(
      stripSpans(workOnInput, [
        {
          start: wStart,
          end: wStart + "tomorrow".length,
          cleanPreposition: true,
        },
      ]),
    ).toBe("deck");
  });

  it("does not strip non-adjacent prepositions elsewhere in the string", () => {
    const input = "Meeting at noon #work";
    const start = input.indexOf("#work");
    expect(stripSpans(input, [{ start, end: start + "#work".length }])).toBe(
      "Meeting at noon",
    );
  });

  it("returns empty string when all content is stripped so callers can fall back", () => {
    const input = "daily";
    expect(stripSpans(input, [{ start: 0, end: 5 }])).toBe("");
  });
});

describe("nlp-shared duration parsing & formatting", () => {
  it.each([
    ["Write spec 30m", 30, "30m"],
    ["Write spec 45min", 45, "45min"],
    ["Deep work 1h", 60, "1h"],
    ["Deep work 1.5h", 90, "1.5h"],
    ["Review 1h30m", 90, "1h30m"],
    ["Review 1h 30m", 90, "1h 30m"],
    ["Sync for 45m", 45, "for 45m"],
  ])("parses %s -> %i minutes", (input, expectedMinutes, expectedMatch) => {
    const parsed = parseDurationToken(input);
    expect(parsed).not.toBeNull();
    expect(parsed?.minutes).toBe(expectedMinutes);
    expect(parsed?.matchedText).toBe(expectedMatch);
  });

  it("ignores bare numbers and embedded alphanumeric tokens", () => {
    expect(parseDurationToken("Read 1984")).toBeNull();
    expect(parseDurationToken("Call room101m")).toBeNull();
    expect(parseDurationToken("100m dash")).toBeNull();
  });

  it("formats durations compactly with no space", () => {
    expect(formatDurationCompact(30)).toBe("30m");
    expect(formatDurationCompact(60)).toBe("1h");
    expect(formatDurationCompact(90)).toBe("1h30m");
    expect(formatDurationCompact(125)).toBe("2h5m");
  });
});

describe("nlp-shared parseTimeOfDay", () => {
  it.each([
    ["Meditate at 8am", "08:00", "at 8am"],
    ["Journal at 8:30pm", "20:30", "at 8:30pm"],
    ["Standup 14:00", "14:00", "14:00"],
    ["Read 08:30", "08:30", "08:30"],
    ["Stretch 12am", "00:00", "12am"],
    ["Lunch 12pm", "12:00", "12pm"],
  ])("parses %s -> %s", (input, expectedHhmm, expectedMatch) => {
    const parsed = parseTimeOfDay(input);
    expect(parsed).not.toBeNull();
    expect(parsed?.hhmm).toBe(expectedHhmm);
    expect(parsed?.matchedText).toBe(expectedMatch);
  });

  it("rejects bare integers and out-of-range times", () => {
    expect(parseTimeOfDay("Read 8 chapters")).toBeNull();
    expect(parseTimeOfDay("Meet at 25:00")).toBeNull();
    expect(parseTimeOfDay("Check 12:99")).toBeNull();
  });
});

describe("nlp-shared parseRecurrencePhrase", () => {
  it("parses simple and interval recurrence phrases", () => {
    expect(parseRecurrencePhrase("Take vitamins daily")).toMatchObject({
      rule: { freq: "DAILY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=DAILY",
      label: "Daily",
    });

    expect(parseRecurrencePhrase("Standup weekdays")).toMatchObject({
      rule: {
        freq: "WEEKLY",
        interval: 1,
        days: [1, 2, 3, 4, 5],
        mode: "strict",
      },
      rrule: "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
      label: "Weekdays",
    });

    expect(parseRecurrencePhrase("Review weekly")).toMatchObject({
      rule: { freq: "WEEKLY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=WEEKLY",
      label: "Weekly",
    });

    expect(parseRecurrencePhrase("Pay rent monthly")).toMatchObject({
      rule: { freq: "MONTHLY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=MONTHLY",
      label: "Monthly",
    });

    expect(parseRecurrencePhrase("Renew domain yearly")).toMatchObject({
      rule: { freq: "YEARLY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=YEARLY",
      label: "Yearly",
    });

    expect(parseRecurrencePhrase("Water plants every 3 days")).toMatchObject({
      rule: { freq: "DAILY", interval: 3, mode: "flexible" },
      rrule: "RRULE:FREQ=DAILY;INTERVAL=3",
      label: "Every 3 days",
    });

    expect(parseRecurrencePhrase("Trash every 2 weeks")).toMatchObject({
      rule: { freq: "WEEKLY", interval: 2, mode: "flexible" },
      rrule: "RRULE:FREQ=WEEKLY;INTERVAL=2",
      label: "Every 2 weeks",
    });
  });

  it("parses single and multi-weekday phrases in strict mode", () => {
    expect(parseRecurrencePhrase("Gym every mon")).toMatchObject({
      rule: { freq: "WEEKLY", interval: 1, days: [1], mode: "strict" },
      rrule: "RRULE:FREQ=WEEKLY;BYDAY=MO",
    });

    expect(parseRecurrencePhrase("Run every wed, mon and fri")).toMatchObject({
      rule: { freq: "WEEKLY", interval: 1, days: [1, 3, 5], mode: "strict" },
      rrule: "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR",
    });
  });

  it("returns null when no recurrence phrase matches", () => {
    expect(parseRecurrencePhrase("Buy milk tomorrow")).toBeNull();
  });
});

describe("nlp-shared getBackspaceDismissKey", () => {
  it("returns the right-most active token key when cursor is at 0 with empty selection", () => {
    const tokens = [
      { key: "project:#work", start: 0 },
      { key: "priority:p1", start: 6 },
      { key: "date:tomorrow", start: 9 },
    ];
    expect(getBackspaceDismissKey(tokens, 0, 0)).toBe("date:tomorrow");
  });

  it("returns null when cursor is not at 0, selection is non-empty, or no active tokens", () => {
    const tokens = [{ key: "priority:p1", start: 0 }];
    expect(getBackspaceDismissKey(tokens, 1, 1)).toBeNull();
    expect(getBackspaceDismissKey(tokens, 0, 2)).toBeNull();
    expect(getBackspaceDismissKey(tokens, null, null)).toBeNull();
    expect(getBackspaceDismissKey([], 0, 0)).toBeNull();
  });
});
