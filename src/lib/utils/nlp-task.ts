import * as chrono from "chrono-node";
import { isToday, isTomorrow, format } from "date-fns";
import type { Project } from "@/lib/types/task";
import type { RecurrenceRule } from "@/lib/utils/recurrence";
import { extractLinks } from "@/lib/utils/link-utils";
import {
  findEscapedRanges,
  formatDurationCompact,
  maskRanges,
  parseDurationToken,
  parseRecurrencePhrase,
  stripEscapes,
  stripSpans,
  type TextSpan,
} from "@/lib/utils/nlp-shared";

export type TaskNlpTokenKind =
  | "link"
  | "project"
  | "label"
  | "priority"
  | "recurrence"
  | "duration"
  | "date";

export interface TaskNlpToken {
  key: string;
  kind: TaskNlpTokenKind;
  label: string;
  matchedText: string;
  start: number;
  end: number;
  cleanPreposition?: boolean;
  rawName?: string;
  url?: string;
  projectId?: string | null;
  priority?: 1 | 2 | 3 | 4;
  recurrence?: RecurrenceRule;
  durationMinutes?: number;
  date?: Date;
  field?: "do_date" | "due_date";
  hasTime?: boolean;
}

export interface TaskNlpSuppressOptions {
  project?: boolean;
  priority?: boolean;
  recurrence?: boolean;
  doDate?: boolean;
  dueDate?: boolean;
}

export interface ParseTaskDraftOptions {
  projects?: ReadonlyArray<Pick<Project, "id" | "name" | "is_archived">>;
  dismissedKeys?: readonly string[];
  suppress?: TaskNlpSuppressOptions;
}

export interface ParsedTaskDraft {
  cleanedTitle: string;
  tokens: TaskNlpToken[];
  links: string[];
  projectId: string | null;
  unmatchedProjectName: string | null;
  labels: string[];
  priority: (1 | 2 | 3 | 4) | null;
  durationMinutes: number | null;
  recurrence: RecurrenceRule | null;
  date: Date | null;
  dateField: "do_date" | "due_date" | null;
  hasTime: boolean;
}

export interface ParsedTaskInput {
  cleanedTitle: string;
  matchedText: string;
  date: Date;
  field: "do_date" | "due_date";
  hasTime: boolean;
}

const PROJECT_TOKEN_RE = /(?:^|(?<=\s))#(?:"([^"]+)"|([^\s,.;:!?#]+))/g;
const LABEL_TOKEN_RE = /(?:^|(?<=\s))@(?:"([^"]+)"|([^\s,.;:!?@]+))/g;
const PRIORITY_TOKEN_RE = /(?:^|(?<=\s))(p([1-4]))(?=$|[\s,.;:!?])/gi;
const DUE_TRIGGER_RE = /\b(due|by|deadline|before)\s*:?\s*$/i;

function normalizeProjectKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, " ");
}

function emptyDraft(cleanedTitle: string): ParsedTaskDraft {
  return {
    cleanedTitle,
    tokens: [],
    links: [],
    projectId: null,
    unmatchedProjectName: null,
    labels: [],
    priority: null,
    durationMinutes: null,
    recurrence: null,
    date: null,
    dateField: null,
    hasTime: false,
  };
}

// Matches src/lib/import/todoist/mapper.ts convention (`⏱ Est: 30m`).
export function appendDurationToDescription(
  description: string,
  minutes: number,
): string {
  const est = `⏱ Est: ${formatDurationCompact(minutes)}`;
  const trimmed = description.trim();
  return trimmed ? `${trimmed}\n${est}` : est;
}

// Masks claimed spans in place so later regex/chrono indices stay aligned to trimmed.
export function parseTaskDraft(
  input: string,
  refDate: Date = new Date(),
  options: ParseTaskDraftOptions = {},
): ParsedTaskDraft {
  const trimmed = input.trim();
  if (trimmed.length < 3) {
    return emptyDraft(stripEscapes(trimmed));
  }

  const dismissed = new Set(options.dismissedKeys ?? []);
  const suppress = options.suppress;
  const escaped = findEscapedRanges(trimmed);
  let masked = maskRanges(trimmed, escaped);

  const rawTokens: TaskNlpToken[] = [];

  // Extract and mask URLs first so #fragments, @handles, p1-p4, and dates inside URLs never match.
  const seenLinks = new Set<string>();
  const linkSpansToMask: TextSpan[] = [];
  const linkExtraSpans = new Map<string, TextSpan[]>();
  for (const link of extractLinks(masked)) {
    linkSpansToMask.push({ start: link.start, end: link.end });
    const key = `link:${link.url}`;
    if (seenLinks.has(link.url)) {
      const extras = linkExtraSpans.get(key) ?? [];
      extras.push({ start: link.start, end: link.end });
      linkExtraSpans.set(key, extras);
      continue;
    }
    seenLinks.add(link.url);
    rawTokens.push({
      key,
      kind: "link",
      label: link.label,
      matchedText: link.matchedText,
      start: link.start,
      end: link.end,
      url: link.url,
    });
  }
  masked = maskRanges(masked, linkSpansToMask);

  const eligibleProjects = (options.projects ?? []).filter(
    (p): p is { id: string; name: string; is_archived: boolean } =>
      !p.is_archived && p.name !== null,
  );
  PROJECT_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  if ((match = PROJECT_TOKEN_RE.exec(masked)) !== null) {
    const rawName = (match[1] ?? match[2] ?? "").trim();
    if (rawName) {
      const normalized = normalizeProjectKey(rawName);
      const matchedProject = eligibleProjects.find(
        (p) => normalizeProjectKey(p.name) === normalized,
      );
      const token: TaskNlpToken = {
        key: `project:${rawName.toLowerCase()}`,
        kind: "project",
        label: matchedProject ? `#${matchedProject.name}` : `#${rawName}`,
        matchedText: match[0],
        start: match.index,
        end: match.index + match[0].length,
        rawName,
        projectId: matchedProject ? matchedProject.id : null,
      };
      masked = maskRanges(masked, [{ start: token.start, end: token.end }]);
      if (!suppress?.project) {
        rawTokens.push(token);
      }
    }
  }

  const seenLabels = new Set<string>();
  const labelSpansToMask: TextSpan[] = [];
  const labelExtraSpans = new Map<string, TextSpan[]>();
  LABEL_TOKEN_RE.lastIndex = 0;
  while ((match = LABEL_TOKEN_RE.exec(masked)) !== null) {
    const rawName = (match[1] ?? match[2] ?? "").trim();
    if (!rawName) continue;
    const start = match.index;
    const end = start + match[0].length;
    labelSpansToMask.push({ start, end });
    const lower = rawName.toLowerCase();
    const key = `label:${lower}`;
    if (seenLabels.has(lower)) {
      const extras = labelExtraSpans.get(key) ?? [];
      extras.push({ start, end });
      labelExtraSpans.set(key, extras);
      continue;
    }
    seenLabels.add(lower);
    rawTokens.push({
      key,
      kind: "label",
      label: `@${rawName}`,
      matchedText: match[0],
      start,
      end,
      rawName,
    });
  }
  masked = maskRanges(masked, labelSpansToMask);

  PRIORITY_TOKEN_RE.lastIndex = 0;
  if ((match = PRIORITY_TOKEN_RE.exec(masked)) !== null) {
    const p = Number.parseInt(match[2], 10) as 1 | 2 | 3 | 4;
    const token: TaskNlpToken = {
      key: `priority:${match[1].toLowerCase()}`,
      kind: "priority",
      label: `P${p}`,
      matchedText: match[1],
      start: match.index,
      end: match.index + match[0].length,
      priority: p,
    };
    masked = maskRanges(masked, [{ start: token.start, end: token.end }]);
    if (!suppress?.priority) {
      rawTokens.push(token);
    }
  }

  const rec = parseRecurrencePhrase(masked);
  if (rec) {
    masked = maskRanges(masked, [{ start: rec.start, end: rec.end }]);
    if (!suppress?.recurrence) {
      rawTokens.push({
        key: `recurrence:${rec.matchedText.toLowerCase()}`,
        kind: "recurrence",
        label: rec.label,
        matchedText: rec.matchedText,
        start: rec.start,
        end: rec.end,
        recurrence: rec.rule,
      });
    }
  }

  const dur = parseDurationToken(masked);
  if (dur) {
    masked = maskRanges(masked, [{ start: dur.start, end: dur.end }]);
    rawTokens.push({
      key: `duration:${dur.matchedText.toLowerCase()}`,
      kind: "duration",
      label: `Est: ${formatDurationCompact(dur.minutes)}`,
      matchedText: dur.matchedText,
      start: dur.start,
      end: dur.end,
      durationMinutes: dur.minutes,
    });
  }

  const chronoResults = chrono.parse(masked, refDate, { forwardDate: true });
  if (chronoResults.length > 0) {
    const res = chronoResults[0];
    const date = res.start.date();
    const hasTime = res.start.isCertain("hour");
    const prefix = masked.slice(0, res.index);
    const field: "do_date" | "due_date" = DUE_TRIGGER_RE.test(prefix)
      ? "due_date"
      : "do_date";
    const isSuppressed =
      field === "due_date"
        ? Boolean(suppress?.dueDate)
        : Boolean(suppress?.doDate);

    if (!isSuppressed) {
      rawTokens.push({
        key: `date:${res.text.toLowerCase()}`,
        kind: "date",
        label: formatTaskNlpChip(field, date, hasTime),
        matchedText: res.text,
        start: res.index,
        end: res.index + res.text.length,
        cleanPreposition: true,
        date,
        field,
        hasTime,
      });
    }
  }

  const activeTokens = rawTokens
    .filter((t) => !dismissed.has(t.key))
    .sort((a, b) => a.start - b.start);

  if (activeTokens.length === 0) {
    return emptyDraft(stripEscapes(trimmed));
  }

  // Unmatched #project stays literal in the title until explicitly created/selected.
  const spansToStrip: TextSpan[] = [];
  for (const t of activeTokens) {
    if (t.kind === "project" && t.projectId === null) continue;
    spansToStrip.push({
      start: t.start,
      end: t.end,
      cleanPreposition: t.cleanPreposition,
    });
    const extras = labelExtraSpans.get(t.key) ?? linkExtraSpans.get(t.key);
    if (extras) spansToStrip.push(...extras);
  }

  let cleanedTitle = stripEscapes(stripSpans(trimmed, spansToStrip));

  if (!cleanedTitle) {
    const firstActiveLink = activeTokens.find((t) => t.kind === "link");
    if (firstActiveLink) {
      cleanedTitle = firstActiveLink.label;
    } else {
      return emptyDraft(stripEscapes(trimmed));
    }
  }

  const links: string[] = [];
  let projectId: string | null = null;
  let unmatchedProjectName: string | null = null;
  const labels: string[] = [];
  let priority: (1 | 2 | 3 | 4) | null = null;
  let durationMinutes: number | null = null;
  let recurrence: RecurrenceRule | null = null;
  let date: Date | null = null;
  let dateField: "do_date" | "due_date" | null = null;
  let hasTime = false;

  for (const token of activeTokens) {
    switch (token.kind) {
      case "link":
        if (token.url) links.push(token.url);
        break;
      case "project":
        if (token.projectId) {
          projectId = token.projectId;
        } else if (token.rawName) {
          unmatchedProjectName = token.rawName;
        }
        break;
      case "label":
        if (token.rawName) labels.push(token.rawName);
        break;
      case "priority":
        priority = token.priority ?? null;
        break;
      case "duration":
        durationMinutes = token.durationMinutes ?? null;
        break;
      case "recurrence":
        recurrence = token.recurrence ?? null;
        break;
      case "date":
        date = token.date ?? null;
        dateField = token.field ?? null;
        hasTime = Boolean(token.hasTime);
        break;
    }
  }

  return {
    cleanedTitle,
    tokens: activeTokens,
    links,
    projectId,
    unmatchedProjectName,
    labels,
    priority,
    durationMinutes,
    recurrence,
    date,
    dateField,
    hasTime,
  };
}

// Kept for single-date callers; delegates to parseTaskDraft.
export function parseTaskInput(
  input: string,
  refDate: Date = new Date(),
): ParsedTaskInput | null {
  const draft = parseTaskDraft(input, refDate);
  if (!draft.date || !draft.dateField) {
    return null;
  }

  const dateToken = draft.tokens.find((t) => t.kind === "date");
  if (!dateToken) {
    return null;
  }

  return {
    cleanedTitle: draft.cleanedTitle,
    matchedText: dateToken.matchedText,
    date: draft.date,
    field: draft.dateField,
    hasTime: draft.hasTime,
  };
}

export function formatTaskNlpChip(
  field: "do_date" | "due_date",
  date: Date,
  hasTime = false,
): string {
  const prefix = field === "do_date" ? "Do: " : "Due: ";
  let datePart = "";

  if (isToday(date)) {
    datePart = "Today";
  } else if (isTomorrow(date)) {
    datePart = "Tomorrow";
  } else {
    datePart = format(date, "EEE, MMM d");
  }

  if (hasTime) {
    datePart += ` ${format(date, "h:mm a")}`;
  }

  return `${prefix}${datePart}`;
}
