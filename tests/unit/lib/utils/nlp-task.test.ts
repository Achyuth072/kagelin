import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  parseTaskInput,
  parseTaskDraft,
  formatTaskNlpChip,
  appendDurationToDescription,
} from "@/lib/utils/nlp-task";

describe("parseTaskInput", () => {
  // Fixed reference date: Wednesday, Nov 25, 2026, 10:00:00 UTC
  const refDate = new Date("2026-11-25T10:00:00Z");

  it('parses "Call dentist tomorrow" as do_date', () => {
    const result = parseTaskInput("Call dentist tomorrow", refDate);
    expect(result).not.toBeNull();
    expect(result?.cleanedTitle).toBe("Call dentist");
    expect(result?.matchedText).toBe("tomorrow");
    expect(result?.field).toBe("do_date");
    expect(result?.hasTime).toBe(false);
    expect(result?.date.getDate()).toBe(26);
    expect(result?.date.getMonth()).toBe(10); // November (0-indexed)
  });

  it('parses "Submit report by Friday" as due_date', () => {
    const result = parseTaskInput("Submit report by Friday", refDate);
    expect(result).not.toBeNull();
    expect(result?.cleanedTitle).toBe("Submit report");
    expect(result?.matchedText).toBe("Friday");
    expect(result?.field).toBe("due_date");
    expect(result?.hasTime).toBe(false);
    expect(result?.date.getDay()).toBe(5); // Friday
  });

  it('parses "Submit report due Friday" as due_date', () => {
    const result = parseTaskInput("Submit report due Friday", refDate);
    expect(result).not.toBeNull();
    expect(result?.cleanedTitle).toBe("Submit report");
    expect(result?.field).toBe("due_date");
  });

  it('returns null for "Read 1984" (no date matched)', () => {
    const result = parseTaskInput("Read 1984", refDate);
    expect(result).toBeNull();
  });

  it('returns null for safety guard when stripped title is empty ("Tomorrow")', () => {
    const result = parseTaskInput("Tomorrow", refDate);
    expect(result).toBeNull();
  });

  it('returns null for "by Friday" or "due tomorrow" (empty title safety guard)', () => {
    expect(parseTaskInput("by Friday", refDate)).toBeNull();
    expect(parseTaskInput("due tomorrow", refDate)).toBeNull();
  });

  it("returns null for inputs shorter than 3 characters", () => {
    expect(parseTaskInput("", refDate)).toBeNull();
    expect(parseTaskInput("a", refDate)).toBeNull();
    expect(parseTaskInput("ab", refDate)).toBeNull();
  });

  it('parses "Meeting on May 12 at 3pm" with time and strips dangling preposition', () => {
    const result = parseTaskInput("Meeting on May 12 at 3pm", refDate);
    expect(result).not.toBeNull();
    expect(result?.cleanedTitle).toBe("Meeting");
    expect(result?.field).toBe("do_date");
    expect(result?.hasTime).toBe(true);
    expect(result?.date.getHours()).toBe(15);
    expect(result?.date.getMonth()).toBe(4); // May
    expect(result?.date.getDate()).toBe(12);
  });
});

describe("formatTaskNlpChip", () => {
  const refDate = new Date("2026-11-25T10:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(refDate);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("formats tomorrow do_date as Do: Tomorrow", () => {
    const tomorrow = new Date(refDate);
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(formatTaskNlpChip("do_date", tomorrow)).toBe("Do: Tomorrow");
  });

  it("formats arbitrary due_date as Due: Fri, Nov 27", () => {
    const target = new Date("2026-11-27T12:00:00Z");
    expect(formatTaskNlpChip("due_date", target)).toMatch(/Due: Fri, Nov 27/);
  });

  it("formats time when hasTime is true", () => {
    const target = new Date("2026-11-27T15:00:00");
    expect(formatTaskNlpChip("do_date", target, true)).toMatch(
      /Do: Fri, Nov 27 3:00 PM/,
    );
  });
});

describe("parseTaskDraft", () => {
  const refDate = new Date("2026-11-25T10:00:00Z");
  const projects = [
    { id: "p-work", name: "Work", is_archived: false },
    { id: "p-deep", name: "Deep Work", is_archived: false },
    { id: "p-old", name: "Archive Me", is_archived: true },
    { id: "p-unreadable", name: null, is_archived: false },
  ];

  it("extracts #project (exact, kebab, quoted) and ignores archived/null projects", () => {
    const exact = parseTaskDraft("Ship spec #work", refDate, { projects });
    expect(exact.projectId).toBe("p-work");
    expect(exact.unmatchedProjectName).toBeNull();
    expect(exact.cleanedTitle).toBe("Ship spec");

    const kebab = parseTaskDraft("Plan sprint #deep-work", refDate, {
      projects,
    });
    expect(kebab.projectId).toBe("p-deep");
    expect(kebab.cleanedTitle).toBe("Plan sprint");

    const quoted = parseTaskDraft('Plan sprint #"Deep Work"', refDate, {
      projects,
    });
    expect(quoted.projectId).toBe("p-deep");
    expect(quoted.cleanedTitle).toBe("Plan sprint");

    const archived = parseTaskDraft("Cleanup #archive-me", refDate, {
      projects,
    });
    expect(archived.projectId).toBeNull();
    expect(archived.unmatchedProjectName).toBe("archive-me");
    // Unmatched #project stays literal in cleanedTitle
    expect(archived.cleanedTitle).toBe("Cleanup #archive-me");
  });

  it("deduplicates @label case-insensitively, preserves emails, and extracts URLs first", () => {
    const draft = parseTaskDraft(
      "Email foo@bar.com check https://x.com#sec @urgent @Work @URGENT",
      refDate,
      { projects },
    );
    expect(draft.projectId).toBeNull();
    expect(draft.labels).toEqual(["urgent", "Work"]);
    expect(draft.links).toEqual(["https://x.com#sec"]);
    expect(draft.cleanedTitle).toBe("Email foo@bar.com check");
  });

  it("masks URLs before project, label, priority, recurrence, duration, and date parsing", () => {
    const draft = parseTaskDraft(
      "Review https://example.com/2026-12-01/p1/daily/30m/@alice#work tomorrow",
      refDate,
      { projects },
    );
    expect(draft.links).toEqual([
      "https://example.com/2026-12-01/p1/daily/30m/@alice#work",
    ]);
    expect(draft.projectId).toBeNull();
    expect(draft.labels).toEqual([]);
    expect(draft.priority).toBeNull();
    expect(draft.recurrence).toBeNull();
    expect(draft.durationMinutes).toBeNull();
    expect(draft.dateField).toBe("do_date");
    expect(draft.cleanedTitle).toBe("Review");
  });

  it("falls back to the first link label when input consists solely of URLs", () => {
    const draft = parseTaskDraft(
      "https://www.github.com/org/repo https://linear.app/issue/KAG-1",
      refDate,
    );
    expect(draft.links).toEqual([
      "https://www.github.com/org/repo",
      "https://linear.app/issue/KAG-1",
    ]);
    expect(draft.cleanedTitle).toBe("github.com/org/repo");
  });

  it("restores a dismissed link URL in cleanedTitle and omits it from links", () => {
    const url = "https://example.com/spec";
    const draft = parseTaskDraft(`Read ${url} p2`, refDate, {
      dismissedKeys: [`link:${url}`],
    });
    expect(draft.links).toEqual([]);
    expect(draft.priority).toBe(2);
    expect(draft.cleanedTitle).toBe(`Read ${url}`);
  });

  it("extracts priority, duration, recurrence, and date in one pass", () => {
    const draft = parseTaskDraft(
      "Review PR #deep-work @eng p1 30m every Mon, Wed deadline Friday",
      refDate,
      { projects },
    );
    expect(draft.cleanedTitle).toBe("Review PR");
    expect(draft.projectId).toBe("p-deep");
    expect(draft.labels).toEqual(["eng"]);
    expect(draft.priority).toBe(1);
    expect(draft.durationMinutes).toBe(30);
    expect(draft.recurrence).toEqual({
      freq: "WEEKLY",
      interval: 1,
      days: [1, 3],
      mode: "strict",
    });
    expect(draft.dateField).toBe("due_date");
    expect(draft.date?.getDay()).toBe(5);
  });

  it("supports richer due_date and do_date triggers without stripping content words", () => {
    expect(parseTaskDraft("Tax filing before Friday", refDate).dateField).toBe(
      "due_date",
    );
    expect(
      parseTaskDraft("Tax filing deadline Friday", refDate).dateField,
    ).toBe("due_date");
    expect(parseTaskDraft("Work on deck tomorrow", refDate)).toMatchObject({
      cleanedTitle: "Work on deck",
      dateField: "do_date",
    });
    expect(parseTaskDraft("Write memo start tomorrow", refDate)).toMatchObject({
      cleanedTitle: "Write memo",
      dateField: "do_date",
    });
    expect(parseTaskDraft("Write memo do tomorrow", refDate)).toMatchObject({
      cleanedTitle: "Write memo",
      dateField: "do_date",
    });
  });

  it("respects backslash escaping and strips leading backslash on cleanedTitle", () => {
    const draft = parseTaskDraft(
      "Fix \\#4 with \\@home \\p1 \\tomorrow",
      refDate,
      { projects },
    );
    expect(draft.tokens).toHaveLength(0);
    expect(draft.cleanedTitle).toBe("Fix #4 with @home p1 tomorrow");
  });

  it("honors dismissedKeys and keeps dismissed tokens literal", () => {
    const draft = parseTaskDraft("Call dentist tomorrow p2", refDate, {
      dismissedKeys: ["date:tomorrow"],
    });
    expect(draft.date).toBeNull();
    expect(draft.priority).toBe(2);
    expect(draft.cleanedTitle).toBe("Call dentist tomorrow");
  });

  it("honors suppress options without stripping suppressed spans", () => {
    const draft = parseTaskDraft("Ship spec p1 due Friday", refDate, {
      suppress: { priority: true, dueDate: true },
    });
    expect(draft.tokens).toHaveLength(0);
    expect(draft.cleanedTitle).toBe("Ship spec p1 due Friday");
  });

  it("appends duration estimate to description", () => {
    expect(appendDurationToDescription("", 30)).toBe("⏱ Est: 30m");
    expect(appendDurationToDescription("Existing note", 90)).toBe(
      "Existing note\n⏱ Est: 1h30m",
    );
  });
});
