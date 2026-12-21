"use client";

import { useDeferredValue, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { NumberFlowGroup } from "@number-flow/react";
import {
  Target,
  CheckCircle2,
  Flame,
  Clock,
  Zap,
  Repeat,
  BarChart3,
  Play,
} from "lucide-react";
import { MetricCard } from "@/components/stats/MetricCard";
import { PeriodSelector } from "@/components/stats/PeriodSelector";
import { StatsExportMenu } from "@/components/stats/StatsExportMenu";
import { TimeOfDayHeatmap } from "@/components/stats/TimeOfDayHeatmap";
import { HabitScoreComparison } from "@/components/stats/HabitScoreComparison";
import { ProjectBreakdownCard } from "@/components/stats/breakdowns/ProjectBreakdownCard";
import { PriorityBreakdownCard } from "@/components/stats/breakdowns/PriorityBreakdownCard";
import { FocusTrendChart } from "@/components/stats/FocusTrendChart";
import { ActivityHeatmap } from "@/components/stats/ActivityHeatmap";
import { GoalsCard } from "@/components/stats/GoalsCard";
import { ProjectionsCard } from "@/components/stats/ProjectionsCard";
import { StatsDrilldownDialog } from "@/components/stats/StatsDrilldownDialog";
import TaskSheet from "@/components/tasks/TaskSheet";
import { useStats } from "@/lib/hooks/useStats";
import { useProjects } from "@/lib/hooks/useProjects";
import { useTasks } from "@/lib/hooks/useTasks";
import { useHabits } from "@/lib/hooks/useHabits";
import { useHeatmapData } from "@/lib/hooks/useHeatmapData";
import { EmptyState } from "@/components/ui/EmptyState";
import { useUiStore } from "@/lib/store/uiStore";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getTrendBucketRange,
  type StatsDrilldownTarget,
} from "@/lib/utils/stats-drilldown";
import type { StatsPeriod } from "@/lib/types/stats";
import type { Task } from "@/lib/types/task";

const PERIOD_LABELS: Record<StatsPeriod, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  "1y": "Last year",
  all: "All time",
};

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatHourLabel(hour: number): string {
  if (hour === 0) return "12:00 AM";
  if (hour === 12) return "12:00 PM";
  return hour > 12 ? `${hour - 12}:00 PM` : `${hour}:00 AM`;
}

export function StatsClient() {
  const statsPeriod = useUiStore((s) => s.statsPeriod);
  const setStatsPeriod = useUiStore((s) => s.setStatsPeriod);
  const [, startTransition] = useTransition();
  const [drilldownTarget, setDrilldownTarget] =
    useState<StatsDrilldownTarget | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);

  const handlePeriodChange = (period: StatsPeriod) => {
    startTransition(() => {
      setStatsPeriod(period);
    });
  };

  const {
    data: stats,
    isLoading,
    isFetching,
    isPlaceholderData,
  } = useStats(statsPeriod);
  const deferredStats = useDeferredValue(stats);
  const deferredPeriod = useDeferredValue(statsPeriod);
  const { data: projects } = useProjects();
  const router = useRouter();
  const { data: openTasks, isLoading: tasksLoading } = useTasks();
  const { data: habits, isLoading: habitsLoading } = useHabits();
  const { activeDays, isLoading: heatmapLoading } = useHeatmapData();

  if (isLoading) {
    return (
      <div className="px-4 md:px-6 py-6">
        <div className="max-w-7xl mx-auto space-y-6">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-10 w-72" />
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-28 md:h-32 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Skeleton className="h-48 w-full rounded-xl" />
            <Skeleton className="h-48 w-full rounded-xl" />
          </div>
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (
    !tasksLoading &&
    !habitsLoading &&
    !heatmapLoading &&
    !openTasks?.length &&
    !habits?.length &&
    activeDays === 0
  ) {
    return (
      <div className="px-4 md:px-6 py-6">
        <h1 className="type-h1 text-2xl md:text-3xl">Statistics</h1>
        <EmptyState
          icon={BarChart3}
          description="Your focus time, finished tasks and habit scores show up here as you use Kagelin."
          action={{
            label: "Start a focus session",
            onClick: () => router.push("/focus"),
            icon: Play,
            shortcut: "F",
          }}
        />
      </div>
    );
  }

  const hasComparison = statsPeriod !== "all";
  const focusTrendData = deferredStats?.dailyTrend || [];

  return (
    <div className="px-4 md:px-6 py-6 pb-12 md:pb-6 scrollbar-hide">
      <div className="max-w-7xl mx-auto space-y-6 md:space-y-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="type-h1 text-2xl md:text-3xl">Statistics</h1>
            <p className="text-xs md:text-sm text-muted-foreground mt-1">
              Track your productivity and progress
            </p>
          </div>
          <StatsExportMenu stats={stats} period={statsPeriod} />
        </div>

        <PeriodSelector
          value={statsPeriod}
          onValueChange={handlePeriodChange}
          isAllLoading={statsPeriod === "all" && isFetching}
          isPeriodLoading={Boolean(isFetching && isPlaceholderData)}
        />

        <NumberFlowGroup>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4">
            <MetricCard
              title="Total Focus"
              value={`${stats?.totalFocusHours || 0}h`}
              icon={Clock}
              trend={hasComparison ? stats?.trends?.focus : undefined}
              isolate={false}
              ariaLabel="Inspect focus sessions for this period"
              onClick={() =>
                setDrilldownTarget({
                  kind: "focus-sessions",
                  title: "Focus sessions",
                  period: deferredPeriod,
                })
              }
            />
            <MetricCard
              title="Sessions"
              value={stats?.totalSessions?.toString() || "0"}
              icon={Zap}
              isolate={false}
              ariaLabel="Inspect focus sessions for this period"
              onClick={() =>
                setDrilldownTarget({
                  kind: "focus-sessions",
                  title: "Focus sessions",
                  period: deferredPeriod,
                })
              }
            />
            <MetricCard
              title="Tasks"
              value={stats?.tasksCompleted?.toString() || "0"}
              icon={CheckCircle2}
              trend={hasComparison ? stats?.trends?.tasks : undefined}
              isolate={false}
              ariaLabel="Inspect completed tasks for this period"
              onClick={() =>
                setDrilldownTarget({
                  kind: "completed-tasks",
                  title: "Completed tasks",
                  period: deferredPeriod,
                })
              }
            />
            <MetricCard
              title="Streak"
              value={`${stats?.currentStreak || 0}d`}
              icon={Flame}
              isolate={false}
            />
            <MetricCard
              title="Rate"
              value={`${stats?.completionRate || 0}%`}
              icon={Target}
              trend={hasComparison ? stats?.trends?.rate : undefined}
              isolate={false}
            />
            <MetricCard
              title="Habits"
              value={stats?.habitReps?.toString() || "0"}
              icon={Repeat}
              trend={hasComparison ? stats?.trends?.habitReps : undefined}
              isolate={false}
            />
          </div>
        </NumberFlowGroup>

        <div>
          <GoalsCard />
        </div>

        <div>
          <FocusTrendChart
            data={focusTrendData}
            periodLabel={PERIOD_LABELS[deferredPeriod]}
            period={deferredPeriod}
            onSelectBucket={(point, granularity) => {
              const range = getTrendBucketRange(point.date, granularity);
              setDrilldownTarget({
                kind: "trend-bucket",
                title: point.tooltipLabel,
                startDate: range.startDate,
                endDate: range.endDate,
                granularity,
              });
            }}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ProjectBreakdownCard
            data={deferredStats?.byProject || []}
            projects={projects || []}
            onSelectProject={(selection) => {
              if (selection.kind === "other") {
                setDrilldownTarget({
                  kind: "other-projects-tasks",
                  title: "Other projects",
                  period: deferredPeriod,
                  excludedProjectIds: selection.excludedProjectIds,
                });
              } else {
                setDrilldownTarget({
                  kind: "project-tasks",
                  title: selection.label,
                  period: deferredPeriod,
                  projectId: selection.projectId,
                });
              }
            }}
          />
          <PriorityBreakdownCard
            data={deferredStats?.byPriority || []}
            onSelectPriority={(priority) =>
              setDrilldownTarget({
                kind: "priority-tasks",
                title: `P${priority} tasks`,
                period: deferredPeriod,
                priority,
              })
            }
          />
        </div>

        <div>
          <TimeOfDayHeatmap
            matrix={deferredStats?.timeOfDay || []}
            onSelectCell={(weekday, hour) =>
              setDrilldownTarget({
                kind: "time-of-day",
                title: `${WEEKDAY_LABELS[weekday] ?? ""} ${formatHourLabel(hour)}`,
                period: deferredPeriod,
                weekday,
                hour,
              })
            }
          />
        </div>

        <div>
          <HabitScoreComparison />
        </div>

        <div>
          <ProjectionsCard />
        </div>

        <div>
          <ActivityHeatmap
            onSelectDay={(date) =>
              setDrilldownTarget({
                kind: "activity-day",
                title: format(parseISO(date), "EEE, MMM d, yyyy"),
                date,
              })
            }
          />
        </div>
      </div>

      <StatsDrilldownDialog
        target={drilldownTarget}
        onOpenChange={(open) => {
          if (!open) setDrilldownTarget(null);
        }}
        projects={projects || []}
        habits={habits || []}
        onSelectTask={(task) => setSelectedTask(task)}
      />

      <TaskSheet
        open={selectedTask !== null}
        onClose={() => setSelectedTask(null)}
        initialTask={selectedTask}
      />
    </div>
  );
}
