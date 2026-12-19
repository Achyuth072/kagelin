import type {
  RecurrenceFrequency,
  RecurrenceRule,
} from "@/lib/utils/recurrence";

export interface TextSpan {
  start: number;
  end: number;
  cleanPreposition?: boolean;
}

export interface ParsedDurationToken {
  minutes: number;
  matchedText: string;
  start: number;
  end: number;
}

export interface ParsedTimeOfDay {
  hhmm: string;
  matchedText: string;
  start: number;
  end: number;
}

export interface ParsedRecurrencePhrase {
  rule: RecurrenceRule;
  rrule: string;
  label: string;
  matchedText: string;
  start: number;
  end: number;
}

const DAY_NUMBER_TO_RRULE: readonly string[] = [
  "SU",
  "MO",
  "TU",
  "WE",
  "TH",
  "FR",
  "SA",
];

const DAY_NUMBER_TO_SHORT: readonly string[] = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
];

const WEEKDAY_NAME_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const ESCAPED_TOKEN_RE = /(?:^|(?<=\s))\\([^\s]+)/g;

const LEADING_TRIGGER_RE =
  /(?:^|\s)(scheduled\s+for|starting\s+at|work\s+on|deadline|before|start|from|due|for|do|on|at|in|by)\s*:?\s*$/i;

const DURATION_RE =
  /(?:^|(?<=\s))(?:(for)\s+)?(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?:\s*(\d+)\s*(?:m|min|mins|minute|minutes))?|(\d+)\s*(?:m|min|mins|minute|minutes))(?=$|[\s,.;:!?])/gi;

const DISTANCE_NOUN_AFTER_RE =
  /^\s+(?:dash|run|swim|walk|sprint|freestyle|race|hurdles|relay|backstroke|butterfly|breaststroke)\b/i;

const TIME_OF_DAY_RE =
  /(?:^|(?<=\s))(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)|(\d{1,2}):(\d{2}))(?=$|[\s,.;:!?])/gi;

const WEEKDAY_TOKEN =
  "(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)";

const RECURRENCE_PATTERNS: ReadonlyArray<{
  re: RegExp;
  build: (match: RegExpExecArray) => {
    rule: RecurrenceRule;
    rrule: string;
    label: string;
  } | null;
}> = [
  {
    re: new RegExp(
      `(?:^|(?<=\\s))every\\s+(${WEEKDAY_TOKEN}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${WEEKDAY_TOKEN})*)(?=$|[\\s,.;:!?])`,
      "gi",
    ),
    build: (match) => {
      const rawDays = match[1];
      const names = rawDays
        .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const dayNums = names
        .map((n) => WEEKDAY_NAME_MAP[n])
        .filter((d): d is number => d !== undefined);
      if (dayNums.length === 0) return null;

      const uniqueSorted = Array.from(new Set(dayNums)).sort((a, b) => a - b);
      const byDay = uniqueSorted.map((d) => DAY_NUMBER_TO_RRULE[d]).join(",");
      const isWeekdays =
        uniqueSorted.length === 5 && uniqueSorted.every((d, i) => d === i + 1);
      const label = isWeekdays
        ? "Weekdays"
        : `Every ${uniqueSorted.map((d) => DAY_NUMBER_TO_SHORT[d]).join(", ")}`;

      return {
        rule: {
          freq: "WEEKLY",
          interval: 1,
          days: uniqueSorted,
          mode: "strict",
        },
        rrule: `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
        label,
      };
    },
  },
  {
    re: /(?:^|(?<=\s))every\s+(\d+)\s+(day|days|week|weeks|month|months|year|years)(?=$|[\s,.;:!?])/gi,
    build: (match) => {
      const interval = Number.parseInt(match[1], 10);
      if (!Number.isFinite(interval) || interval < 1) return null;
      const rawUnit = match[2].toLowerCase().replace(/s$/, "");
      const freqMap: Record<string, RecurrenceFrequency> = {
        day: "DAILY",
        week: "WEEKLY",
        month: "MONTHLY",
        year: "YEARLY",
      };
      const freq = freqMap[rawUnit];
      if (!freq) return null;
      const unitLabel = interval === 1 ? rawUnit : `${rawUnit}s`;
      return {
        rule: { freq, interval, mode: "flexible" },
        rrule:
          interval === 1
            ? `RRULE:FREQ=${freq}`
            : `RRULE:FREQ=${freq};INTERVAL=${interval}`,
        label:
          interval === 1
            ? `${freq[0]}${freq.slice(1).toLowerCase()}`
            : `Every ${interval} ${unitLabel}`,
      };
    },
  },
  {
    re: /(?:^|(?<=\s))(?:every\s+weekdays?|weekdays?)(?=$|[\s,.;:!?])/gi,
    build: () => ({
      rule: {
        freq: "WEEKLY",
        interval: 1,
        days: [1, 2, 3, 4, 5],
        mode: "strict",
      },
      rrule: "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
      label: "Weekdays",
    }),
  },
  {
    re: /(?:^|(?<=\s))(?:every\s+day|daily)(?=$|[\s,.;:!?])/gi,
    build: () => ({
      rule: { freq: "DAILY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=DAILY",
      label: "Daily",
    }),
  },
  {
    re: /(?:^|(?<=\s))(?:every\s+week|weekly)(?=$|[\s,.;:!?])/gi,
    build: () => ({
      rule: { freq: "WEEKLY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=WEEKLY",
      label: "Weekly",
    }),
  },
  {
    re: /(?:^|(?<=\s))(?:every\s+month|monthly)(?=$|[\s,.;:!?])/gi,
    build: () => ({
      rule: { freq: "MONTHLY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=MONTHLY",
      label: "Monthly",
    }),
  },
  {
    re: /(?:^|(?<=\s))(?:every\s+year|yearly|annually)(?=$|[\s,.;:!?])/gi,
    build: () => ({
      rule: { freq: "YEARLY", interval: 1, mode: "flexible" },
      rrule: "RRULE:FREQ=YEARLY",
      label: "Yearly",
    }),
  },
];

export function findEscapedRanges(input: string): TextSpan[] {
  const spans: TextSpan[] = [];
  ESCAPED_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ESCAPED_TOKEN_RE.exec(input)) !== null) {
    spans.push({
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return spans;
}

export function stripEscapes(input: string): string {
  ESCAPED_TOKEN_RE.lastIndex = 0;
  return input.replace(ESCAPED_TOKEN_RE, "$1");
}

export function maskRanges(
  input: string,
  spans: ReadonlyArray<{ start: number; end: number }>,
): string {
  if (spans.length === 0) return input;
  const chars = input.split("");
  for (const span of spans) {
    const start = Math.max(0, span.start);
    const end = Math.min(chars.length, span.end);
    for (let i = start; i < end; i++) {
      chars[i] = " ";
    }
  }
  return chars.join("");
}

export function stripSpans(input: string, spans: readonly TextSpan[]): string {
  if (spans.length === 0) return input.trim().replace(/\s+/g, " ");

  const expanded: Array<{ start: number; end: number }> = [];
  for (const span of spans) {
    let start = Math.max(0, span.start);
    const end = Math.min(input.length, span.end);
    if (span.cleanPreposition && start > 0) {
      const before = input.slice(0, start);
      const triggerMatch = LEADING_TRIGGER_RE.exec(before);
      if (triggerMatch) {
        const leadingSpace = triggerMatch[0].startsWith(" ") ? 1 : 0;
        start = triggerMatch.index + leadingSpace;
      }
    }
    expanded.push({ start, end });
  }

  expanded.sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const cur of expanded) {
    const prev = merged[merged.length - 1];
    if (prev && cur.start <= prev.end) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }

  let out = "";
  let cursor = 0;
  for (const span of merged) {
    out += input.slice(cursor, span.start);
    cursor = span.end;
  }
  out += input.slice(cursor);

  return out.replace(/\s+/g, " ").trim();
}

export function parseDurationToken(input: string): ParsedDurationToken | null {
  DURATION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DURATION_RE.exec(input)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const after = input.slice(end);
    if (DISTANCE_NOUN_AFTER_RE.test(after)) {
      continue;
    }

    const hoursStr = match[2];
    const minsAfterHoursStr = match[3];
    const onlyMinsStr = match[4];

    let minutes = 0;
    if (hoursStr !== undefined) {
      minutes += Math.round(Number.parseFloat(hoursStr) * 60);
      if (minsAfterHoursStr !== undefined) {
        minutes += Number.parseInt(minsAfterHoursStr, 10);
      }
    } else if (onlyMinsStr !== undefined) {
      minutes += Number.parseInt(onlyMinsStr, 10);
    }

    if (!Number.isFinite(minutes) || minutes <= 0) {
      continue;
    }

    return {
      minutes,
      matchedText: match[0],
      start,
      end,
    };
  }

  return null;
}

export function formatDurationCompact(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h}h${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function parseTimeOfDay(input: string): ParsedTimeOfDay | null {
  TIME_OF_DAY_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TIME_OF_DAY_RE.exec(input)) !== null) {
    let hour: number;
    let minute: number;

    if (match[3] !== undefined) {
      // 12-hour format with am/pm
      hour = Number.parseInt(match[1], 10);
      minute = match[2] !== undefined ? Number.parseInt(match[2], 10) : 0;
      if (hour < 1 || hour > 12 || minute < 0 || minute > 59) {
        continue;
      }
      const period = match[3].toLowerCase();
      if (period === "am") {
        hour = hour === 12 ? 0 : hour;
      } else {
        hour = hour === 12 ? 12 : hour + 12;
      }
    } else {
      // 24-hour HH:mm format
      hour = Number.parseInt(match[4], 10);
      minute = Number.parseInt(match[5], 10);
      if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
        continue;
      }
    }

    const hhmm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    return {
      hhmm,
      matchedText: match[0],
      start: match.index,
      end: match.index + match[0].length,
    };
  }

  return null;
}

export function parseRecurrencePhrase(
  input: string,
): ParsedRecurrencePhrase | null {
  for (const { re, build } of RECURRENCE_PATTERNS) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(input)) !== null) {
      const built = build(match);
      if (!built) continue;
      return {
        ...built,
        matchedText: match[0],
        start: match.index,
        end: match.index + match[0].length,
      };
    }
  }

  return null;
}

export function getBackspaceDismissKey(
  activeTokens: ReadonlyArray<{ key: string; start: number }>,
  selectionStart: number | null | undefined,
  selectionEnd: number | null | undefined,
): string | null {
  if (selectionStart !== 0 || selectionEnd !== 0) return null;
  if (activeTokens.length === 0) return null;

  let rightMost = activeTokens[0];
  for (let i = 1; i < activeTokens.length; i++) {
    if (activeTokens[i].start >= rightMost.start) {
      rightMost = activeTokens[i];
    }
  }
  return rightMost.key;
}
