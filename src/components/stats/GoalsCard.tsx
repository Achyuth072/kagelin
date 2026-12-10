"use client";

import { useRouter } from "next/navigation";
import { NumberFlowGroup } from "@number-flow/react";
import { Target } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CircularProgress } from "@/components/ui/circular-progress";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useUiStore } from "@/lib/store/uiStore";
import { useGoalProgress } from "@/lib/hooks/useGoalProgress";
import { cn } from "@/lib/utils";

interface GoalsCardProps {
  className?: string;
}

interface GoalRing {
  key: string;
  label: string;
  value: number;
  target: number;
  unit: string;
}

export function GoalsCard({ className }: GoalsCardProps) {
  const goals = useUiStore((s) => s.goals);
  const { data: progress, isLoading } = useGoalProgress();

  const rings: GoalRing[] = [];
  if (goals.dailyFocusHours != null) {
    rings.push({
      key: "daily-focus",
      label: "Daily Focus",
      value: progress?.focusHoursToday ?? 0,
      target: goals.dailyFocusHours,
      unit: "h",
    });
  }
  if (goals.weeklyFocusHours != null) {
    rings.push({
      key: "weekly-focus",
      label: "Weekly Focus",
      value: progress?.focusHoursThisWeek ?? 0,
      target: goals.weeklyFocusHours,
      unit: "h",
    });
  }
  if (goals.dailyTasksCompleted != null) {
    rings.push({
      key: "daily-tasks",
      label: "Daily Tasks",
      value: progress?.tasksCompletedToday ?? 0,
      target: goals.dailyTasksCompleted,
      unit: "",
    });
  }
  if (goals.weeklyTasksCompleted != null) {
    rings.push({
      key: "weekly-tasks",
      label: "Weekly Tasks",
      value: progress?.tasksCompletedThisWeek ?? 0,
      target: goals.weeklyTasksCompleted,
      unit: "",
    });
  }

  const router = useRouter();

  // Nothing to display yet: a slim one-line prompt instead of a tall empty
  // card, so an unconfigured Goals section doesn't wedge a gap into the page.
  if (!isLoading && rings.length === 0) {
    return (
      <button
        type="button"
        onClick={() => router.push("/settings?tab=preferences")}
        className={cn(
          "flex w-full items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3 text-left text-sm text-muted-foreground transition-seijaku-fast hover:border-border hover:text-foreground",
          className,
        )}
      >
        <Target className="h-4 w-4 shrink-0" strokeWidth={2.25} />
        <span>Set a daily or weekly goal to track progress here</span>
      </button>
    );
  }

  return (
    <Card className={cn("p-4 sm:p-6 border-border", className)}>
      <div className="space-y-4">
        <div>
          <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Goals
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            Daily and weekly targets — not affected by the period selector
          </p>
        </div>

        {isLoading ? (
          <Skeleton className="h-32 w-full rounded-lg" />
        ) : (
          <NumberFlowGroup>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {rings.map((ring) => {
                const displayValue =
                  ring.unit === "h"
                    ? Math.round(ring.value * 10) / 10
                    : ring.value;
                return (
                  <div
                    key={ring.key}
                    className="flex flex-col items-center gap-2 text-center"
                  >
                    <CircularProgress
                      value={ring.value}
                      max={ring.target}
                      size={72}
                      strokeWidth={6}
                      label={`${displayValue} of ${ring.target}${ring.unit} — ${ring.label}`}
                    >
                      <span className="inline-flex items-baseline justify-center whitespace-nowrap text-sm font-mono font-bold text-foreground tabular-nums">
                        <AnimatedNumber
                          value={displayValue}
                          isolate={false}
                          className="tabular-nums"
                        />
                        /{ring.target}
                        {ring.unit}
                      </span>
                    </CircularProgress>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {ring.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </NumberFlowGroup>
        )}
      </div>
    </Card>
  );
}
