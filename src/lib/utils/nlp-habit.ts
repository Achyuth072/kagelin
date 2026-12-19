import {
  MAX_FREQUENCY_DAYS,
  type FrequencyPeriod,
  type TargetType,
} from "@/lib/types/habit";
import { isTimeUnit } from "@/lib/utils/habit-focus";
import {
  findEscapedRanges,
  maskRanges,
  parseTimeOfDay,
  stripEscapes,
  stripSpans,
  type TextSpan,
} from "@/lib/utils/nlp-shared";

export type HabitNlpTokenKind =
  "frequency" | "target" | "reminder" | "reminder_days";

export interface HabitNlpToken {
  key: string;
  kind: HabitNlpTokenKind;
  label: string;
  matchedText: string;
  start: number;
  end: number;
}

export interface ParseHabitInputOptions {
  dismissedKeys?: readonly string[];
  suppressedKinds?: readonly HabitNlpTokenKind[];
  isGuestMode?: boolean;
}

export interface ParsedHabitInput {
  name: string;
  habit_type: "boolean" | "measurable";
  frequency_count?: number;
  frequency_days?: number;
  frequency_period?: FrequencyPeriod;
  target_type?: TargetType;
  target_value?: number;
  unit?: string;
  reminder_time?: string;
  reminder_days?: number;
  allow_focus_timer?: boolean;
  tokens: HabitNlpToken[];
}

// Bitmask for Mon–Fri (bit 0 = Sunday, bits 1..5 = Mon..Fri).
export const WEEKDAYS_REMINDER_MASK = 62;

const NON_UNIT_WORDS = new Set([
  "am",
  "pm",
  "at",
  "on",
  "in",
  "by",
  "to",
  "for",
  "of",
  "and",
  "or",
  "the",
  "a",
  "an",
  "day",
  "days",
  "week",
  "weeks",
  "month",
  "months",
  "year",
  "years",
  "daily",
  "weekly",
  "monthly",
  "weekdays",
  "weekday",
  "x",
  "time",
  "times",
  "every",
]);

const TIME_MINUTE_ALIAS = /^(?:m|min|mins|minute|minutes)$/i;
const TIME_HOUR_ALIAS = /^(?:h|hr|hrs|hour|hours)$/i;

const EVERY_N_DAYS_RE = /(?:^|(?<=\s))every\s+(\d+)\s+days?(?=$|[\s,.;:!?])/gi;
const TIMES_PER_WEEK_RE =
  /(?:^|(?<=\s))(\d+)\s*(?:x\s*(?:\/|\s+a\s+|\s+per\s+)|times\s*(?:\/|\s+a\s+|\s+per\s+))week(?=$|[\s,.;:!?])/gi;
const TIMES_PER_MONTH_RE =
  /(?:^|(?<=\s))(\d+)\s*(?:x\s*(?:\/|\s+a\s+|\s+per\s+)|times\s*(?:\/|\s+a\s+|\s+per\s+))month(?=$|[\s,.;:!?])/gi;
const WEEKDAYS_RE = /(?:^|(?<=\s))(?:on\s+)?weekdays?(?=$|[\s,.;:!?])/gi;
const DAILY_RE = /(?:^|(?<=\s))(?:every\s+day|daily)(?=$|[\s,.;:!?])/gi;

const MEASURABLE_TARGET_RE =
  /(?:^|(?<=\s))(?:(at\s+most|max|under|<=|≤)|(?:at\s+least|>=|≥))?\s*(\d+(?:\.\d+)?)(?:([A-Za-z]+)|\s+([A-Za-z]+))(?=$|[\s,.;:!?])/gi;

function clampFrequencyDays(days: number): number {
  return Math.min(Math.max(1, Math.round(days)), MAX_FREQUENCY_DAYS);
}

function normalizeUnit(rawUnit: string): string {
  if (TIME_MINUTE_ALIAS.test(rawUnit)) return "min";
  if (TIME_HOUR_ALIAS.test(rawUnit)) return "hr";
  return rawUnit;
}

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

interface MatchedFrequency {
  frequency_count: number;
  frequency_period?: FrequencyPeriod;
  frequency_days?: number;
  reminder_days?: number;
  label: string;
  matchedText: string;
  start: number;
  end: number;
  isWeekdays: boolean;
}

function extractFrequency(masked: string): MatchedFrequency | null {
  EVERY_N_DAYS_RE.lastIndex = 0;
  let match = EVERY_N_DAYS_RE.exec(masked);
  if (match) {
    const rawN = Number.parseInt(match[1], 10);
    if (Number.isFinite(rawN) && rawN >= 1) {
      const days = clampFrequencyDays(rawN);
      return {
        frequency_count: 1,
        frequency_days: days,
        frequency_period: undefined,
        label: days === 1 ? "Freq: Daily" : `Freq: Every ${days} days`,
        matchedText: match[0],
        start: match.index,
        end: match.index + match[0].length,
        isWeekdays: false,
      };
    }
  }

  TIMES_PER_WEEK_RE.lastIndex = 0;
  match = TIMES_PER_WEEK_RE.exec(masked);
  if (match) {
    const count = Number.parseInt(match[1], 10);
    if (Number.isFinite(count) && count >= 1) {
      return {
        frequency_count: count,
        frequency_period: "week",
        frequency_days: undefined,
        label: `Freq: ${count}x/week`,
        matchedText: match[0],
        start: match.index,
        end: match.index + match[0].length,
        isWeekdays: false,
      };
    }
  }

  TIMES_PER_MONTH_RE.lastIndex = 0;
  match = TIMES_PER_MONTH_RE.exec(masked);
  if (match) {
    const count = Number.parseInt(match[1], 10);
    if (Number.isFinite(count) && count >= 1) {
      return {
        frequency_count: count,
        frequency_period: "month",
        frequency_days: undefined,
        label: `Freq: ${count}x/month`,
        matchedText: match[0],
        start: match.index,
        end: match.index + match[0].length,
        isWeekdays: false,
      };
    }
  }

  WEEKDAYS_RE.lastIndex = 0;
  match = WEEKDAYS_RE.exec(masked);
  if (match) {
    return {
      frequency_count: 5,
      frequency_period: "week",
      frequency_days: undefined,
      reminder_days: WEEKDAYS_REMINDER_MASK,
      label: "Freq: 5x/week",
      matchedText: match[0],
      start: match.index,
      end: match.index + match[0].length,
      isWeekdays: true,
    };
  }

  DAILY_RE.lastIndex = 0;
  match = DAILY_RE.exec(masked);
  if (match) {
    return {
      frequency_count: 1,
      frequency_period: "day",
      frequency_days: undefined,
      label: "Freq: Daily",
      matchedText: match[0],
      start: match.index,
      end: match.index + match[0].length,
      isWeekdays: false,
    };
  }

  return null;
}

interface MatchedTarget {
  target_type: TargetType;
  target_value: number;
  unit: string;
  matchedText: string;
  start: number;
  end: number;
}

function extractTarget(masked: string): MatchedTarget | null {
  MEASURABLE_TARGET_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MEASURABLE_TARGET_RE.exec(masked)) !== null) {
    const atMostPrefix = match[1];
    const valueStr = match[2];
    const compactUnit = match[3];
    const spacedUnit = match[4];
    const rawUnit = compactUnit ?? spacedUnit;
    if (!rawUnit) continue;

    // Avoid hijacking time-of-day tokens (e.g. "8am", "9pm") or frequency words.
    if (NON_UNIT_WORDS.has(rawUnit.toLowerCase())) continue;

    const value = Number.parseFloat(valueStr);
    if (!Number.isFinite(value) || value <= 0) continue;

    return {
      target_type: atMostPrefix ? "at_most" : "at_least",
      target_value: value,
      unit: normalizeUnit(rawUnit),
      matchedText: match[0].trimStart(),
      start: match.index + (match[0].length - match[0].trimStart().length),
      end: match.index + match[0].length,
    };
  }

  return null;
}

// Frequency stays N-in-D-days per ADR 0019; mask claimed spans so indices stay aligned.
export function parseHabitInput(
  input: string,
  options: ParseHabitInputOptions = {},
): ParsedHabitInput {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      name: "",
      habit_type: "boolean",
      tokens: [],
    };
  }

  const dismissed = new Set(options.dismissedKeys ?? []);
  const suppressedKinds = new Set(options.suppressedKinds ?? []);
  const isSkipped = (kind: HabitNlpTokenKind, key: string) =>
    suppressedKinds.has(kind) || dismissed.has(key);
  const guestSuffix = options.isGuestMode ? " (needs account)" : "";
  const escaped = findEscapedRanges(trimmed);
  let masked = maskRanges(trimmed, escaped);

  const tokens: HabitNlpToken[] = [];
  const activeSpans: TextSpan[] = [];
  const result: ParsedHabitInput = {
    name: trimmed,
    habit_type: "boolean",
    tokens,
  };

  const freq = extractFrequency(masked);
  let weekdaysReminderActive = false;
  let weekdaysSpan: TextSpan | null = null;
  if (freq) {
    masked = maskRanges(masked, [{ start: freq.start, end: freq.end }]);
    const freqKey = `frequency:${freq.matchedText.toLowerCase()}`;
    const freqDismissed = isSkipped("frequency", freqKey);

    if (!freqDismissed) {
      result.frequency_count = freq.frequency_count;
      result.frequency_period = freq.frequency_period;
      result.frequency_days = freq.frequency_days;
      tokens.push({
        key: freqKey,
        kind: "frequency",
        label: freq.label,
        matchedText: freq.matchedText,
        start: freq.start,
        end: freq.end,
      });
    }

    if (freq.isWeekdays) {
      const remindDaysKey = `reminder_days:${freq.matchedText.toLowerCase()}`;
      weekdaysReminderActive = !isSkipped("reminder_days", remindDaysKey);
      weekdaysSpan = { start: freq.start, end: freq.end };
      if (!freqDismissed || weekdaysReminderActive) {
        activeSpans.push(weekdaysSpan);
      }
      if (weekdaysReminderActive) {
        result.reminder_days = WEEKDAYS_REMINDER_MASK;
      }
    } else if (!freqDismissed) {
      activeSpans.push({ start: freq.start, end: freq.end });
    }
  }

  // Claim target before reminder time so "20m" maps to target, not a clock time.
  const target = extractTarget(masked);
  if (target) {
    masked = maskRanges(masked, [{ start: target.start, end: target.end }]);
    const targetKey = `target:${target.matchedText.toLowerCase()}`;
    if (!isSkipped("target", targetKey)) {
      result.habit_type = "measurable";
      result.target_type = target.target_type;
      result.target_value = target.target_value;
      result.unit = target.unit;
      if (target.target_type !== "at_most" && isTimeUnit(target.unit)) {
        result.allow_focus_timer = true;
      }
      const prefixSymbol = target.target_type === "at_most" ? "≤ " : "";
      tokens.push({
        key: targetKey,
        kind: "target",
        label: `Target: ${prefixSymbol}${target.target_value} ${target.unit}`,
        matchedText: target.matchedText,
        start: target.start,
        end: target.end,
      });
      activeSpans.push({ start: target.start, end: target.end });
    }
  }

  const time = parseTimeOfDay(masked);
  let reminderTimeActive = false;
  if (time) {
    masked = maskRanges(masked, [{ start: time.start, end: time.end }]);
    const timeKey = `reminder:${time.matchedText.toLowerCase()}`;
    if (!isSkipped("reminder", timeKey)) {
      reminderTimeActive = true;
      result.reminder_time = time.hhmm;
      activeSpans.push({ start: time.start, end: time.end });
      const formattedTime = formatTime12h(time.hhmm);
      tokens.push({
        key: timeKey,
        kind: "reminder",
        label: weekdaysReminderActive
          ? `Remind: Weekdays ${formattedTime}${guestSuffix}`
          : `Remind: ${formattedTime}${guestSuffix}`,
        matchedText: time.matchedText,
        start: time.start,
        end: time.end,
      });
    }
  }

  // Emit a separate chip when weekdays has no reminder time so users see none is set.
  if (freq?.isWeekdays && weekdaysReminderActive && !reminderTimeActive) {
    const remindDaysKey = `reminder_days:${freq.matchedText.toLowerCase()}`;
    tokens.push({
      key: remindDaysKey,
      kind: "reminder_days",
      label: `Remind days: Mon–Fri (no time set)${guestSuffix}`,
      matchedText: freq.matchedText,
      start: freq.start,
      end: freq.end,
    });
  }

  tokens.sort((a, b) => a.start - b.start);

  const stripped = stripEscapes(stripSpans(trimmed, activeSpans));
  result.name = stripped.length > 0 ? stripped : stripEscapes(trimmed);

  return result;
}
