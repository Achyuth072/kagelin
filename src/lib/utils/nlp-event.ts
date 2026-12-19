import * as chrono from "chrono-node";
import { format } from "date-fns";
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

export type EventNlpTokenKind = "date" | "duration" | "recurrence";

export interface EventNlpToken {
  key: string;
  kind: EventNlpTokenKind;
  label: string;
  matchedText: string;
  start: number;
  end: number;
}

export interface ParseEventInputOptions {
  dismissedKeys?: readonly string[];
}

export interface ParsedEventInput {
  title: string;
  start?: Date;
  end?: Date;
  allDay: boolean;
  recurrenceRule?: string;
  recurrenceLabel?: string;
  durationMinutes?: number;
  tokens: EventNlpToken[];
}

const DEFAULT_EVENT_DURATION_MS = 3_600_000;

function formatEventDateLabel(
  start: Date,
  end: Date | undefined,
  allDay: boolean,
): string {
  if (allDay) {
    return format(start, "MMM d");
  }
  if (end) {
    return `${format(start, "MMM d, h:mm a")} – ${format(end, "h:mm a")}`;
  }
  return format(start, "MMM d, h:mm a");
}

// Masks claimed spans in place so later indices stay aligned to trimmed.
export function parseEventInput(
  input: string,
  refDate: Date = new Date(),
  options: ParseEventInputOptions = {},
): ParsedEventInput {
  const trimmed = input.trim();
  if (!trimmed) {
    return { title: "", allDay: false, tokens: [] };
  }

  const dismissed = new Set(options.dismissedKeys ?? []);
  const escaped = findEscapedRanges(trimmed);
  let masked = maskRanges(trimmed, escaped);

  const tokens: EventNlpToken[] = [];
  const activeSpans: TextSpan[] = [];

  const recurrence = parseRecurrencePhrase(masked);
  let recurrenceRule: string | undefined;
  let recurrenceLabel: string | undefined;
  if (recurrence) {
    const key = `recurrence:${recurrence.matchedText.toLowerCase()}`;
    masked = maskRanges(masked, [
      { start: recurrence.start, end: recurrence.end },
    ]);
    if (!dismissed.has(key)) {
      recurrenceRule = recurrence.rrule;
      recurrenceLabel = recurrence.label;
      tokens.push({
        key,
        kind: "recurrence",
        label: `Repeats: ${recurrence.label} · rule saved`,
        matchedText: recurrence.matchedText,
        start: recurrence.start,
        end: recurrence.end,
      });
      activeSpans.push({
        start: recurrence.start,
        end: recurrence.end,
        cleanPreposition: true,
      });
    }
  }

  const duration = parseDurationToken(masked);
  const durationKey = duration
    ? `duration:${duration.matchedText.toLowerCase()}`
    : null;
  if (duration) {
    masked = maskRanges(masked, [{ start: duration.start, end: duration.end }]);
  }

  const results = chrono.parse(masked, refDate);
  const result = results[0];
  const dateKey = result ? `date:${result.text.toLowerCase()}` : null;
  const dateActive = Boolean(result && dateKey && !dismissed.has(dateKey));

  let start: Date | undefined;
  let end: Date | undefined;
  let allDay = false;
  let hasExplicitRange = false;

  if (result && dateActive && dateKey) {
    start = result.start.date();
    allDay = result.start.isCertain("day") && !result.start.isCertain("hour");
    hasExplicitRange = Boolean(result.end);
    const explicitEnd = result.end?.date();
    const useDurationForEnd =
      !hasExplicitRange &&
      !allDay &&
      duration !== null &&
      durationKey !== null &&
      !dismissed.has(durationKey);

    end = explicitEnd
      ? explicitEnd
      : useDurationForEnd
        ? new Date(start.getTime() + duration.minutes * 60_000)
        : new Date(start.getTime() + DEFAULT_EVENT_DURATION_MS);

    tokens.push({
      key: dateKey,
      kind: "date",
      label: formatEventDateLabel(start, explicitEnd, allDay),
      matchedText: result.text,
      start: result.index,
      end: result.index + result.text.length,
    });
    activeSpans.push({
      start: result.index,
      end: result.index + result.text.length,
      cleanPreposition: true,
    });
  }

  // Chrono ranges win over standalone duration; all-day events ignore stray duration.
  let durationMinutes: number | undefined;
  if (
    duration &&
    durationKey &&
    !dismissed.has(durationKey) &&
    !(dateActive && (hasExplicitRange || allDay))
  ) {
    durationMinutes = duration.minutes;
    tokens.push({
      key: durationKey,
      kind: "duration",
      label: `Duration: ${formatDurationCompact(duration.minutes)}`,
      matchedText: duration.matchedText,
      start: duration.start,
      end: duration.end,
    });
    activeSpans.push({
      start: duration.start,
      end: duration.end,
      cleanPreposition: true,
    });
  }

  tokens.sort((a, b) => a.start - b.start);

  const stripped = stripEscapes(stripSpans(trimmed, activeSpans));
  const title = stripped || stripEscapes(trimmed);

  return {
    title,
    start,
    end,
    allDay,
    recurrenceRule,
    recurrenceLabel,
    durationMinutes,
    tokens,
  };
}
