"use client";

import { useContext, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QueryClientContext } from "@tanstack/react-query";
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Repeat,
  Scissors,
  Timer,
  X,
} from "lucide-react";
import { format, isBefore, isSameDay, parseISO } from "date-fns";
import { useTasks } from "@/lib/hooks/useTasks";
import { useHabits, type HabitWithEntries } from "@/lib/hooks/useHabits";
import { selectHabitsToday } from "@/lib/utils/habits-today";
import { HabitsTodayModule } from "@/components/habits/HabitsTodayModule";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { categorizeTaskSchedule } from "@/lib/utils/task-metrics";
import {
  getCloseTheDayTriageQueue,
  getLingeringTasks,
} from "@/lib/utils/day-cut";
import {
  deriveDayCapacitySummary,
  formatDayCapacityLabel,
  formatTodayLimitLabel,
} from "@/lib/utils/dayContext";
import { useDedicatedCalendarEventsQuery } from "@/lib/hooks/useCalendarEventsList";
import { useTodayFocusSessions } from "@/lib/hooks/useTodayFocusSessions";
import { useCurrentTime } from "@/lib/hooks/useCurrentTime";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useUiStore } from "@/lib/store/uiStore";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useOptionalVault } from "@/lib/vault/provider";
import { isSelfHostedMode } from "@/lib/data";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/types/task";
import type { CalendarEvent } from "@/lib/types/calendar-event";

const LINK_PREFETCH =
  isSelfHostedMode() || process.env.NEXT_PUBLIC_IS_CAPACITOR === "true"
    ? undefined
    : true;

const PILL_CLASS =
  "relative inline-flex shrink-0 items-center gap-1.5 h-8 px-2.5 rounded-lg bg-card border border-border hover:bg-accent hover:border-border-strong text-xs font-medium text-foreground transition-colors duration-150 tabular-nums before:absolute before:-inset-y-1.5 before:inset-x-0 md:before:hidden before:content-['']";

interface DailyBriefStripProps {
  projectId?: string;
  filter?: string;
}

export function DailyBriefStrip({
  projectId = "all",
  filter,
}: DailyBriefStripProps) {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) {
    return (
      <DailyBriefStripView
        projectId={projectId}
        filter={filter}
        tasks={[]}
        habits={[]}
        events={[]}
        focusCount={0}
      />
    );
  }

  return <DailyBriefStripConnected projectId={projectId} filter={filter} />;
}

function DailyBriefStripConnected({
  projectId = "all",
  filter,
}: DailyBriefStripProps) {
  const { data: tasks = [] } = useTasks({ projectId: "all" });
  const { data: habits = [] } = useHabits();
  const { data: events = [] } = useDedicatedCalendarEventsQuery();
  const { data: focusCount = 0 } = useTodayFocusSessions();

  return (
    <DailyBriefStripView
      projectId={projectId}
      filter={filter}
      tasks={tasks}
      habits={habits}
      events={events}
      focusCount={focusCount}
    />
  );
}

interface DailyBriefStripViewProps extends DailyBriefStripProps {
  tasks: Task[];
  habits: HabitWithEntries[];
  events: CalendarEvent[];
  focusCount: number;
}

function DailyBriefStripView({
  projectId = "all",
  filter,
  tasks,
  habits,
  events,
  focusCount,
}: DailyBriefStripViewProps) {
  const router = useRouter();
  const { trigger } = useHaptic();
  const isMobile = useMediaQuery("(max-width: 640px)");
  const [habitsOpen, setHabitsOpen] = useState(false);
  useBackNavigation(habitsOpen && isMobile, () => setHabitsOpen(false));
  const setShowDailyBrief = useUiStore((state) => state.setShowDailyBrief);
  const setDayCutOpen = useUiStore((state) => state.setDayCutOpen);
  const dayClosedDate = useUiStore((state) => state.dayClosedDate);
  const activeDailyNoteDate = useUiStore((state) => state.activeDailyNoteDate);
  const setActiveDailyNoteDate = useUiStore(
    (state) => state.setActiveDailyNoteDate,
  );
  const todayLimit = useUiStore((state) => state.todayLimit);
  const dailyCapacityHours = useUiStore((state) => state.dailyCapacityHours);
  const vault = useOptionalVault();
  const now = useCurrentTime(60_000);
  const { formatTime } = useTimeFormat();
  const todayKey = format(now, "yyyy-MM-dd");
  const isDayClosed = dayClosedDate === todayKey;
  const hasTodayNote = Boolean(vault?.savedDailyNoteDates.has(todayKey));
  const isDailyNoteOpen = activeDailyNoteDate === todayKey;

  const lingeringCount = getLingeringTasks(tasks, now).length;
  const postCloseNewCount = isDayClosed
    ? getCloseTheDayTriageQueue(tasks, now).length
    : 0;
  const { doneCount: habitsDone, totalCount: habitsTotal } = selectHabitsToday(
    habits,
    now,
  );

  let todayCount = 0;
  let overdueCount = 0;
  for (const task of tasks) {
    if (task.is_completed || task.parent_id) continue;
    const category = categorizeTaskSchedule(task, now);
    if (category === "planned_today" || category === "due_today") {
      todayCount += 1;
    } else if (category === "overdue") {
      overdueCount += 1;
    }
  }
  const todayLimitLabel = formatTodayLimitLabel(todayCount, todayLimit);
  const dayCapacity = deriveDayCapacitySummary(events, now, dailyCapacityHours);
  const dayCapacityLabel = formatDayCapacityLabel(dayCapacity);

  const nextEvent = events
    .filter((e) => !e.is_archived && e.start_time)
    .map((e) => ({ event: e, start: parseISO(e.start_time) }))
    .filter(
      ({ start }) =>
        !isNaN(start.getTime()) &&
        isSameDay(start, now) &&
        !isBefore(start, now),
    )
    .sort((a, b) => a.start.getTime() - b.start.getTime())[0];

  const handleTasksClick = () => {
    trigger("toggle");
    if (projectId !== "all" || filter) {
      router.push("/");
      return;
    }
    const container = document.querySelector<HTMLElement>(
      '[data-task-list-scroll-container="true"]',
    );
    if (container) {
      container.scrollTo({ top: 0, behavior: "smooth" });
      container.focus();
    }
  };

  return (
    <div data-testid="daily-brief-strip" className="px-4 md:px-6 pb-2 shrink-0">
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide touch-pan-x min-h-11 py-1.5 -my-1.5 md:min-h-8 md:py-0 md:my-0">
        <button type="button" onClick={handleTasksClick} className={PILL_CLASS}>
          <CheckCircle2
            className="h-3.5 w-3.5 text-muted-foreground shrink-0"
            strokeWidth={2.25}
          />
          {todayCount === 0 && overdueCount === 0 ? (
            <span>All clear today</span>
          ) : (
            <span>
              {todayCount} today
              {overdueCount > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  · {overdueCount} overdue
                </span>
              )}
              {todayLimitLabel && (
                <span
                  data-testid="today-limit-indicator"
                  className="text-warning-surface-foreground"
                >
                  {" "}
                  · {todayLimitLabel}
                </span>
              )}
            </span>
          )}
        </button>

        <button
          type="button"
          aria-pressed={isDailyNoteOpen}
          onClick={() => {
            trigger("toggle");
            setActiveDailyNoteDate(isDailyNoteOpen ? null : todayKey);
          }}
          className={cn(
            PILL_CLASS,
            isDailyNoteOpen && "bg-accent border-border-strong",
          )}
        >
          <BookOpen
            className="h-3.5 w-3.5 text-muted-foreground shrink-0"
            strokeWidth={2.25}
          />
          <span>Daily Note</span>
          {hasTodayNote && (
            <span
              data-testid="daily-note-saved-dot"
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-brand shrink-0"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            trigger("toggle");
            setDayCutOpen(true);
          }}
          className={cn(
            PILL_CLASS,
            isDayClosed && "bg-secondary border-border-strong",
          )}
        >
          {isDayClosed ? (
            <Check
              className="h-3.5 w-3.5 text-brand-text shrink-0"
              strokeWidth={2.25}
            />
          ) : (
            <Scissors
              className="h-3.5 w-3.5 text-muted-foreground shrink-0"
              strokeWidth={2.25}
            />
          )}
          <span>
            {isDayClosed
              ? postCloseNewCount > 0
                ? `Day closed · ${postCloseNewCount} new`
                : "Day closed"
              : lingeringCount > 0
                ? `Close the Day · ${lingeringCount}`
                : "Close the Day"}
          </span>
        </button>

        {habitsTotal > 0 &&
          (isMobile ? (
            <Drawer open={habitsOpen} onOpenChange={setHabitsOpen}>
              <DrawerTrigger asChild>
                <button
                  type="button"
                  onClick={() => trigger("toggle")}
                  className={PILL_CLASS}
                  aria-label={`Habits today: ${habitsDone} of ${habitsTotal}`}
                >
                  <Repeat
                    className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                    strokeWidth={2.25}
                  />
                  <span>
                    {habitsDone}/{habitsTotal} habits
                  </span>
                </button>
              </DrawerTrigger>
              <DrawerContent className="p-0 overflow-hidden">
                <DrawerTitle className="sr-only">Habits Today</DrawerTitle>
                <DrawerDescription className="sr-only">
                  Quick check-in for habits due today
                </DrawerDescription>
                <div className="overflow-y-auto scrollbar-hide px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
                  <HabitsTodayModule habits={habits} variant="drawer" />
                </div>
              </DrawerContent>
            </Drawer>
          ) : (
            <Popover open={habitsOpen} onOpenChange={setHabitsOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  onClick={() => trigger("toggle")}
                  className={PILL_CLASS}
                  aria-label={`Habits today: ${habitsDone} of ${habitsTotal}`}
                >
                  <Repeat
                    className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                    strokeWidth={2.25}
                  />
                  <span>
                    {habitsDone}/{habitsTotal} habits
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-80 max-w-[calc(100vw-2rem)] p-3"
              >
                <HabitsTodayModule habits={habits} variant="popover" />
              </PopoverContent>
            </Popover>
          ))}

        <Link href="/calendar" prefetch={LINK_PREFETCH} className={PILL_CLASS}>
          <Calendar
            className="h-3.5 w-3.5 text-muted-foreground shrink-0"
            strokeWidth={2.25}
          />
          {nextEvent ? (
            <span className="inline-flex items-center gap-1">
              <span>Next:</span>
              <span className="truncate max-w-[140px] sm:max-w-[200px]">
                {nextEvent.event.title || "Untitled"}
              </span>
              <span className="text-muted-foreground">
                · {formatTime(nextEvent.start)}
              </span>
            </span>
          ) : (
            <span>No more events</span>
          )}
          {dayCapacityLabel && (
            <span
              data-testid="daily-capacity-indicator"
              className={
                dayCapacity.openMinutes === 0
                  ? "text-destructive-surface-foreground"
                  : "text-muted-foreground"
              }
            >
              · {dayCapacityLabel}
            </span>
          )}
        </Link>

        <Link href="/focus" prefetch={LINK_PREFETCH} className={PILL_CLASS}>
          <Timer
            className="h-3.5 w-3.5 text-muted-foreground shrink-0"
            strokeWidth={2.25}
          />
          <span>
            {focusCount === 0
              ? "Start focus"
              : `${focusCount} focus ${focusCount === 1 ? "session" : "sessions"} today`}
          </span>
        </Link>

        <button
          type="button"
          onClick={() => {
            trigger("toggle");
            setShowDailyBrief(false);
          }}
          aria-label="Hide Daily Brief"
          title="Hide brief (re-enable in Preferences)"
          className="shrink-0 inline-flex items-center justify-center h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors duration-150"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2.25} />
        </button>
      </div>
    </div>
  );
}
