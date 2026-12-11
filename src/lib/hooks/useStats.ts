import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import {
  subDays,
  startOfDay,
  format,
  eachDayOfInterval,
  parseISO,
} from "date-fns";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import { PERIOD_DAY_COUNT, type StatsPeriod } from "@/lib/types/stats";
import type { Habit } from "@/lib/types/habit";
import { dayValue } from "@/lib/utils/habit-score";

export interface DailyStats {
  date: string; // ISO 'yyyy-MM-dd' (local)
  hours: number;
  totalSessions: number;
  tasksCompleted: number;
  habitReps: number;
}

export interface StatsTrend {
  value: number;
  isPositive: boolean;
}

export interface ProjectBreakdownCount {
  projectId: string | null;
  count: number;
}

export interface PriorityBreakdownCount {
  priority: 1 | 2 | 3 | 4;
  count: number;
}

export interface StatsData {
  totalFocusHours: number;
  totalSessions: number;
  tasksCompleted: number;
  completionRate: number;
  currentStreak: number;
  dailyTrend: DailyStats[];
  habitReps: number;
  trends: {
    focus: StatsTrend;
    tasks: StatsTrend;
    rate: StatsTrend;
    habitReps: StatsTrend;
  };
  byProject: ProjectBreakdownCount[];
  byPriority: PriorityBreakdownCount[];
  /** Minutes of focus, indexed [weekday][hour]. weekday 0=Mon..6=Sun (local). */
  timeOfDay: number[][];
}

interface StatsLog {
  start_time: string;
  duration_seconds: number | null;
}

interface StatsTask {
  is_completed: boolean;
  completed_at: string | null;
  project_id?: string | null;
  priority?: 1 | 2 | 3 | 4;
}

interface StatsHabitEntry {
  date: string;
}

type StatsHabit = Pick<
  Habit,
  "id" | "habit_type" | "target_type" | "target_value"
>;

interface RawHabitEntry extends StatsHabitEntry {
  habit_id: string;
  value: number;
}

export function selectCompletedHabitEntries(
  entries: RawHabitEntry[],
  habits: StatsHabit[],
): RawHabitEntry[] {
  const habitById = new Map(habits.map((h) => [h.id, h]));
  return entries.filter((e) => {
    const habit = habitById.get(e.habit_id) ?? {
      habit_type: "boolean" as const,
    };
    return dayValue(e.value, habit) >= 1;
  });
}

/**
 * Returns the lower bound (inclusive) for the data this period's UI displays,
 * or null for "all" (no lower bound).
 */
function periodStart(period: StatsPeriod, now: Date): Date | null {
  if (period === "all") return null;
  return startOfDay(subDays(now, PERIOD_DAY_COUNT[period] - 1));
}

/**
 * Returns the lower bound (inclusive) for the prior period used to compute
 * trend deltas, or null when there's no meaningful "previous" window (period
 * is "all", or the period has no fixed length).
 */
function prevPeriodStart(period: StatsPeriod, now: Date): Date | null {
  if (period === "all") return null;
  return startOfDay(subDays(now, PERIOD_DAY_COUNT[period] * 2 - 1));
}

/**
 * The lower bound to actually fetch from the data source: current period +
 * an equal-length prior period (for trend deltas). Null = fetch everything.
 */
function fetchLowerBound(
  period: StatsPeriod,
  now: Date = new Date(),
): Date | null {
  return prevPeriodStart(period, now);
}

/**
 * Processes raw stats data in a single pass per collection to optimize
 * performance (Phase 52 perf goal: O(n), no nested loops over the inputs).
 */
export function calculateStats(
  logs: StatsLog[],
  tasks: StatsTask[],
  habitEntries: StatsHabitEntry[],
  period: StatsPeriod = "30d",
  now: Date = new Date(),
): StatsData {
  const currentStart = periodStart(period, now);
  const currentStartMs = currentStart ? currentStart.getTime() : -Infinity;
  const prevStart = prevPeriodStart(period, now);
  const prevStartMs = prevStart ? prevStart.getTime() : null;
  const hasPrevWindow = prevStartMs !== null;

  const dailyMap = new Map<
    string,
    {
      hours: number;
      totalSessions: number;
      tasksCompleted: number;
      habitReps: number;
    }
  >();
  const getBucket = (key: string) => {
    let bucket = dailyMap.get(key);
    if (!bucket) {
      bucket = {
        hours: 0,
        totalSessions: 0,
        tasksCompleted: 0,
        habitReps: 0,
      };
      dailyMap.set(key, bucket);
    }
    return bucket;
  };

  let minActivityMs: number | null = null;
  const trackMin = (ms: number) => {
    if (minActivityMs === null || ms < minActivityMs) minActivityMs = ms;
  };

  const activityDates = new Set<string>();
  const timeOfDay: number[][] = Array.from({ length: 7 }, () =>
    new Array(24).fill(0),
  );

  let currentFocusSec = 0;
  let currentSessions = 0;
  let prevFocusSec = 0;

  for (let i = 0; i < logs.length; i++) {
    const log = logs[i];
    const seconds = log.duration_seconds || 0;
    const startMs = Date.parse(log.start_time);
    const localDate = new Date(startMs);
    const dateKey = format(localDate, "yyyy-MM-dd");
    activityDates.add(dateKey);

    if (startMs >= currentStartMs) {
      currentFocusSec += seconds;
      currentSessions += 1;
      trackMin(startMs);

      const bucket = getBucket(dateKey);
      bucket.hours += seconds / 3600;
      bucket.totalSessions += 1;

      const weekday = (localDate.getDay() + 6) % 7; // Mon=0..Sun=6
      timeOfDay[weekday][localDate.getHours()] += seconds / 60;
    } else if (hasPrevWindow && startMs >= prevStartMs!) {
      prevFocusSec += seconds;
    }
  }

  let currentCompleted = 0;
  let prevCompleted = 0;
  let incompleteCount = 0;
  const byProjectMap = new Map<string | null, number>();
  const byPriorityCounts: Record<1 | 2 | 3 | 4, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
  };

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (!task.is_completed) {
      incompleteCount++;
      continue;
    }
    if (!task.completed_at) continue;

    const completedMs = Date.parse(task.completed_at);
    const dateKey = format(new Date(completedMs), "yyyy-MM-dd");
    activityDates.add(dateKey);

    if (completedMs >= currentStartMs) {
      currentCompleted++;
      trackMin(completedMs);

      const bucket = getBucket(dateKey);
      bucket.tasksCompleted += 1;

      const projectKey = task.project_id ?? null;
      byProjectMap.set(projectKey, (byProjectMap.get(projectKey) ?? 0) + 1);
      if (task.priority) {
        byPriorityCounts[task.priority] += 1;
      }
    } else if (hasPrevWindow && completedMs >= prevStartMs!) {
      prevCompleted++;
    }
  }

  const currentTotal = currentCompleted + incompleteCount;
  const prevTotal = prevCompleted + incompleteCount;

  let currentHabitReps = 0;
  let prevHabitReps = 0;
  for (let i = 0; i < habitEntries.length; i++) {
    const entry = habitEntries[i];
    // Parse bare yyyy-MM-dd as local midnight so window matches focus/task local bucketing.
    const entryMs = parseISO(entry.date).getTime();
    if (entryMs >= currentStartMs) {
      currentHabitReps++;
      getBucket(entry.date).habitReps += 1;
    } else if (hasPrevWindow && entryMs >= prevStartMs!) {
      prevHabitReps++;
    }
  }

  let currentStreak = 0;
  if (activityDates.size > 0) {
    const checkDate = new Date(now);
    const getDateKey = (d: Date) => format(d, "yyyy-MM-dd");

    if (!activityDates.has(getDateKey(checkDate))) {
      checkDate.setDate(checkDate.getDate() - 1);
    }

    while (activityDates.has(getDateKey(checkDate))) {
      currentStreak++;
      checkDate.setDate(checkDate.getDate() - 1);
      if (currentStreak > 365) break;
    }
  }

  const calculateTrend = (curr: number, prev: number): StatsTrend => {
    if (prev === 0) return { value: curr > 0 ? 100 : 0, isPositive: curr > 0 };
    const diff = ((curr - prev) / prev) * 100;
    return {
      value: Math.abs(Math.round(diff * 10) / 10),
      isPositive: diff > 0,
    };
  };

  const trendStart =
    currentStart ??
    (minActivityMs !== null
      ? startOfDay(new Date(minActivityMs))
      : startOfDay(now));
  const trendEnd = startOfDay(now);
  const trendDays =
    trendStart > trendEnd
      ? [trendEnd]
      : eachDayOfInterval({ start: trendStart, end: trendEnd });

  const dailyTrend: DailyStats[] = trendDays.map((d) => {
    const key = format(d, "yyyy-MM-dd");
    const bucket = dailyMap.get(key);
    return {
      date: key,
      hours: bucket ? Math.round(bucket.hours * 10) / 10 : 0,
      totalSessions: bucket ? bucket.totalSessions : 0,
      tasksCompleted: bucket ? bucket.tasksCompleted : 0,
      habitReps: bucket ? bucket.habitReps : 0,
    };
  });

  const currentRate =
    currentTotal > 0 ? (currentCompleted / currentTotal) * 100 : 0;
  const prevRate = prevTotal > 0 ? (prevCompleted / prevTotal) * 100 : 0;

  const byProject: ProjectBreakdownCount[] = Array.from(
    byProjectMap.entries(),
  ).map(([projectId, count]) => ({ projectId, count }));

  const byPriority: PriorityBreakdownCount[] = ([1, 2, 3, 4] as const).map(
    (priority) => ({ priority, count: byPriorityCounts[priority] }),
  );

  return {
    totalFocusHours: Math.round((currentFocusSec / 3600) * 10) / 10,
    totalSessions: currentSessions,
    tasksCompleted: currentCompleted,
    completionRate: Math.round(currentRate),
    currentStreak,
    dailyTrend,
    habitReps: currentHabitReps,
    trends: {
      focus: calculateTrend(currentFocusSec, prevFocusSec),
      tasks: calculateTrend(currentCompleted, prevCompleted),
      rate: calculateTrend(currentRate, prevRate),
      habitReps: calculateTrend(currentHabitReps, prevHabitReps),
    },
    byProject,
    byPriority,
    timeOfDay: timeOfDay.map((row) => row.map((m) => Math.round(m))),
  };
}

const STATS_STALE_TIME = 5 * 60 * 1000;
const PERIOD_ORDER: StatsPeriod[] = ["7d", "30d", "90d", "1y", "all"];

interface RawStatsPayload {
  rawLogs: StatsLog[];
  rawTasks: StatsTask[];
  rawHabitEntries: RawHabitEntry[];
  rawHabits: StatsHabit[];
}

export function useStats(period: StatsPeriod = "30d") {
  const { isGuestMode } = useAuth();
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ["stats-dashboard", isGuestMode, period],
    staleTime: STATS_STALE_TIME,
    placeholderData: (previousData) => previousData,
    queryFn: async (): Promise<StatsData> => {
      const now = new Date();

      if (!isGuestMode) {
        const minIdx = PERIOD_ORDER.indexOf(period);
        for (let i = minIdx; i < PERIOD_ORDER.length; i++) {
          const candidateKey = [
            "stats-dashboard",
            "raw",
            isGuestMode,
            PERIOD_ORDER[i],
          ];
          const state =
            queryClient.getQueryState<RawStatsPayload>(candidateKey);
          if (
            state?.data &&
            !state.isInvalidated &&
            Date.now() - state.dataUpdatedAt < STATS_STALE_TIME
          ) {
            return calculateStats(
              state.data.rawLogs,
              state.data.rawTasks,
              selectCompletedHabitEntries(
                state.data.rawHabitEntries,
                state.data.rawHabits,
              ),
              period,
              now,
            );
          }
        }
      }

      let rawLogs: StatsLog[];
      let rawTasks: StatsTask[];
      let rawHabitEntries: RawHabitEntry[];
      let rawHabits: StatsHabit[];
      const lowerBound = fetchLowerBound(period, now);

      if (isGuestMode) {
        rawLogs = lowerBound
          ? mockStore
              .getFocusLogs()
              .filter((log) => log.start_time >= lowerBound.toISOString())
          : mockStore.getFocusLogs();
        rawTasks = mockStore.getTasks();
        rawHabits = mockStore.getHabits();
        rawHabitEntries = lowerBound
          ? mockStore
              .getHabitEntries()
              .filter((entry) => entry.date >= format(lowerBound, "yyyy-MM-dd"))
          : mockStore.getHabitEntries();
      } else {
        const adapter = getDataAdapter();
        const lowerIso = lowerBound?.toISOString();
        const lowerDate = lowerBound
          ? format(lowerBound, "yyyy-MM-dd")
          : undefined;

        const [logs, tasks, habitEntries, habits] = await Promise.all([
          adapter.focus.listFocusLogs({
            startIso: lowerIso,
            ascending: true,
          }),
          adapter.auth.getUserId().then((userId) => {
            if (!userId) throw new Error("Not authenticated");
            return adapter.focus.listStatsTasks(userId);
          }),
          adapter.focus.listStatsHabitEntries(lowerDate),
          adapter.focus.listStatsHabits(),
        ]);

        rawLogs = logs;
        rawTasks = tasks;
        rawHabitEntries = habitEntries;
        rawHabits = habits;

        queryClient.setQueryData<RawStatsPayload>(
          ["stats-dashboard", "raw", isGuestMode, period],
          { rawLogs, rawTasks, rawHabitEntries, rawHabits },
        );
      }

      return calculateStats(
        rawLogs,
        rawTasks,
        selectCompletedHabitEntries(rawHabitEntries, rawHabits),
        period,
        now,
      );
    },
  });
}
