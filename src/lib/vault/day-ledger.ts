import { endOfDay, format, parseISO, startOfDay } from "date-fns";
import { isUnreadable } from "@/lib/crypto/unreadable";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { FocusLog } from "@/lib/types/focus";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type Habit,
  type HabitEntry,
  type HabitWithEntries,
} from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";
import { getCompletedTodayTasks } from "@/lib/utils/day-cut";
import {
  type DayCapacitySummary,
  deriveDayCapacitySummary,
  deriveRangeCapacitySummary,
  formatDurationMinutes,
  formatFocusMinutes,
  isVirtualHabitBlock,
} from "@/lib/utils/dayContext";
import { dayValue } from "@/lib/utils/habit-score";
import {
  filterDrilldownFocusLogs,
  filterDrilldownTasks,
  type StatsDrilldownTarget,
} from "@/lib/utils/stats-drilldown";

export interface DayLedgerRange {
  startDate: string; // local YYYY-MM-DD (inclusive)
  endDate: string; // local YYYY-MM-DD (inclusive)
}

export interface DayLedgerData {
  tasks: Task[];
  habits: HabitWithEntries[];
  events: CalendarEvent[];
  focusLogs: FocusLog[];
  dailyCapacityHours?: number;
}

export type DayLedgerHabitState =
  "done" | "not_done" | "skipped" | "rest" | "unknown";

export interface DayLedgerHabitEntry {
  habitId: string;
  habitName: string | null;
  habitColor: string;
  habitType: Habit["habit_type"];
  targetValue: number | null;
  unit: string | null;
  date: string;
  state: DayLedgerHabitState;
  value: number | null;
  notes: string | null;
  notesUnreadable: boolean;
}

export interface DayLedgerHabitCounts {
  done: number;
  notDone: number;
  skipped: number;
  rest: number;
  unknown: number;
}

export interface DayLedgerSummary {
  range: DayLedgerRange;
  isRange: boolean;
  completedTasks: Task[];
  postponedTasks: Task[];
  habits: DayLedgerHabitEntry[];
  habitCounts: DayLedgerHabitCounts;
  events: CalendarEvent[];
  capacity: DayCapacitySummary;
  meetingLoadLabel: string;
  focusLogs: FocusLog[];
  totalFocusSeconds: number;
  focusLabel: string;
}

function toLocalDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = parseISO(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return format(parsed, "yyyy-MM-dd");
}

function isDateInRange(
  value: string | null | undefined,
  range: DayLedgerRange,
): boolean {
  const key = toLocalDateKey(value);
  return key !== null && key >= range.startDate && key <= range.endDate;
}

function classifyHabitEntry(
  entry: HabitEntry | null,
  habit: Habit,
): DayLedgerHabitState {
  if (!entry) return "unknown";
  if (entry.value === ENTRY_VALUE_REST) return "rest";
  if (entry.value === ENTRY_VALUE_SKIPPED) return "skipped";
  return dayValue(entry.value, habit) === 1 ? "done" : "not_done";
}

function toHabitLedgerEntry(
  habit: Habit,
  date: string,
  entry: HabitEntry | null,
): DayLedgerHabitEntry {
  const notesUnreadable = entry ? isUnreadable(entry, "notes") : false;
  return {
    habitId: habit.id,
    habitName: habit.name,
    habitColor: habit.color,
    habitType: habit.habit_type,
    targetValue: habit.target_value ?? null,
    unit: habit.unit ?? null,
    date,
    state: classifyHabitEntry(entry, habit),
    value: entry ? entry.value : null,
    notes: entry?.notes ?? null,
    notesUnreadable,
  };
}

function emptyLedger(range: DayLedgerRange): DayLedgerSummary {
  return {
    range,
    isRange: range.startDate !== range.endDate,
    completedTasks: [],
    postponedTasks: [],
    habits: [],
    habitCounts: { done: 0, notDone: 0, skipped: 0, rest: 0, unknown: 0 },
    events: [],
    capacity: { meetingMinutes: 0, openMinutes: 0, capacityMinutes: 0 },
    meetingLoadLabel: "0m",
    focusLogs: [],
    totalFocusSeconds: 0,
    focusLabel: "0m",
  };
}

function countHabitState(
  counts: DayLedgerHabitCounts,
  state: DayLedgerHabitState,
): void {
  if (state === "done") counts.done += 1;
  else if (state === "not_done") counts.notDone += 1;
  else if (state === "skipped") counts.skipped += 1;
  else if (state === "rest") counts.rest += 1;
  else counts.unknown += 1;
}

export function selectDayLedger(
  range: DayLedgerRange,
  data: DayLedgerData,
): DayLedgerSummary {
  const start = parseISO(range.startDate);
  const end = parseISO(range.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return emptyLedger(range);
  }
  const startDay = startOfDay(start);
  const endDay = startOfDay(end);
  if (startDay > endDay) {
    return emptyLedger(range);
  }

  const isRange = range.startDate !== range.endDate;
  const dailyCapacityHours = data.dailyCapacityHours ?? 0;

  const target: StatsDrilldownTarget = isRange
    ? {
        kind: "trend-bucket",
        title: "",
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: "day",
      }
    : {
        kind: "activity-day",
        title: "",
        date: range.startDate,
      };

  const completedTasks = isRange
    ? filterDrilldownTasks(data.tasks, target).filter((task) => !task.parent_id)
    : getCompletedTodayTasks(data.tasks, startDay);

  const postponedTasks = data.tasks.filter(
    (task) =>
      !task.is_completed &&
      !task.parent_id &&
      (task.postpone_count ?? 0) > 0 &&
      (isDateInRange(task.original_do_date, range) ||
        isDateInRange(task.do_date, range)),
  );

  const habitItems: DayLedgerHabitEntry[] = [];
  const habitCounts: DayLedgerHabitCounts = {
    done: 0,
    notDone: 0,
    skipped: 0,
    rest: 0,
    unknown: 0,
  };

  for (const habit of data.habits) {
    if (!isRange) {
      const entry =
        habit.entries.find((e) => e.date === range.startDate) ?? null;
      if (habit.archived_at && !entry) continue;
      const item = toHabitLedgerEntry(habit, range.startDate, entry);
      habitItems.push(item);
      countHabitState(habitCounts, item.state);
    } else {
      const matchingEntries = habit.entries
        .filter((e) => e.date >= range.startDate && e.date <= range.endDate)
        .sort((a, b) => a.date.localeCompare(b.date));
      for (const entry of matchingEntries) {
        const item = toHabitLedgerEntry(habit, entry.date, entry);
        habitItems.push(item);
        countHabitState(habitCounts, item.state);
      }
    }
  }

  const rangeStartMs = startDay.getTime();
  const rangeEndMs = endOfDay(endDay).getTime();

  const events = data.events
    .filter((event) => {
      if (event.all_day || isVirtualHabitBlock(event)) return false;
      const eventStartMs = parseISO(event.start_time).getTime();
      const eventEndMs = parseISO(event.end_time).getTime();
      if (
        Number.isNaN(eventStartMs) ||
        Number.isNaN(eventEndMs) ||
        eventEndMs <= eventStartMs
      ) {
        return false;
      }
      return eventEndMs > rangeStartMs && eventStartMs < rangeEndMs;
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const capacity = isRange
    ? deriveRangeCapacitySummary(range.startDate, range.endDate, data.events, {
        dailyCapacityHours,
        includeArchived: true,
      })
    : deriveDayCapacitySummary(data.events, startDay, dailyCapacityHours, {
        includeArchived: true,
      });

  const focusLogs = filterDrilldownFocusLogs(data.focusLogs, target);
  const totalFocusSeconds = focusLogs.reduce(
    (sum, log) => sum + Math.max(0, log.duration_seconds || 0),
    0,
  );

  return {
    range,
    isRange,
    completedTasks,
    postponedTasks,
    habits: habitItems,
    habitCounts,
    events,
    capacity,
    meetingLoadLabel: formatDurationMinutes(capacity.meetingMinutes),
    focusLogs,
    totalFocusSeconds,
    focusLabel: formatFocusMinutes(totalFocusSeconds),
  };
}
