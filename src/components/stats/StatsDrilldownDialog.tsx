"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, isToday, isYesterday, parseISO } from "date-fns";
import { CheckCircle2, Clock, X } from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useIsDrawer,
} from "@/components/ui/responsive-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ReadableText } from "@/components/encryption/ReadableText";
import { useAuth } from "@/components/AuthProvider";
import { getDataAdapter } from "@/lib/data";
import { mockStore } from "@/lib/mock/mock-store";
import { useTasks } from "@/lib/hooks/useTasks";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { formatFocusMinutes } from "@/lib/utils/dayContext";
import {
  filterDrilldownFocusLogs,
  filterDrilldownTasks,
  getDrilldownQueryWindow,
  getDrilldownTabs,
  resolveFocusSessionTitle,
  type StatsDrilldownTab,
  type StatsDrilldownTarget,
} from "@/lib/utils/stats-drilldown";
import type { Task, Project } from "@/lib/types/task";
import type { Habit } from "@/lib/types/habit";
import type { FocusLog } from "@/lib/types/focus";
import { cn } from "@/lib/utils";

interface StatsDrilldownDialogProps {
  target: StatsDrilldownTarget | null;
  onOpenChange: (open: boolean) => void;
  projects: Project[];
  habits: Habit[];
  onSelectTask: (task: Task) => void;
}

export function StatsDrilldownDialog({
  target,
  onOpenChange,
  projects,
  habits,
  onSelectTask,
}: StatsDrilldownDialogProps) {
  const open = target !== null;

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      {target && (
        <StatsDrilldownBody
          target={target}
          projects={projects}
          habits={habits}
          onSelectTask={onSelectTask}
        />
      )}
    </ResponsiveDialog>
  );
}

function StatsDrilldownBody({
  target,
  projects,
  habits,
  onSelectTask,
}: {
  target: StatsDrilldownTarget;
  projects: Project[];
  habits: Habit[];
  onSelectTask: (task: Task) => void;
}) {
  const isMobile = useIsDrawer();
  const { isGuestMode } = useAuth();
  const { formatTime } = useTimeFormat();

  const tabs = getDrilldownTabs(target);
  const showsSessions = tabs.includes("sessions");
  const hasMultipleTabs = tabs.length > 1;

  const [selectedTab, setSelectedTab] = useState<StatsDrilldownTab>(tabs[0]);
  const [prevTargetKey, setPrevTargetKey] = useState<string>(
    JSON.stringify(target),
  );
  const currentTargetKey = JSON.stringify(target);
  if (currentTargetKey !== prevTargetKey) {
    setPrevTargetKey(currentTargetKey);
    setSelectedTab(tabs[0]);
  }
  const activeTab = tabs.includes(selectedTab) ? selectedTab : tabs[0];

  // Fetch full completed tasks lazily only while this dialog is mounted/open.
  const { data: allTasks = [], isLoading: tasksLoading } = useTasks({
    showCompleted: true,
    enabled: true,
  });

  const window = getDrilldownQueryWindow(target);

  const { data: rawLogs = [], isLoading: logsLoading } = useQuery({
    queryKey: [
      "stats-drilldown-logs",
      isGuestMode,
      window.startIso ?? "all",
      window.endIso ?? "now",
    ],
    enabled: showsSessions,
    staleTime: 60000,
    queryFn: async (): Promise<FocusLog[]> => {
      if (isGuestMode) {
        return mockStore.getFocusLogs().filter((log) => {
          if (window.startIso && log.start_time < window.startIso) return false;
          if (window.endIso && log.start_time > window.endIso) return false;
          return true;
        });
      }
      return getDataAdapter().focus.listFocusLogs({
        startIso: window.startIso,
        endIso: window.endIso,
        ascending: false,
      });
    },
  });

  const matchedTasks = filterDrilldownTasks(allTasks, target);
  const matchedLogs = showsSessions
    ? filterDrilldownFocusLogs(rawLogs, target)
    : [];

  const projectById = new Map(projects.map((p) => [p.id, p]));
  const taskTitleById = new Map(allTasks.map((t) => [t.id, t.content]));
  const habitNameById = new Map(habits.map((h) => [h.id, h.name]));

  const formatTimestamp = (iso: string) => {
    const date = parseISO(iso);
    if (isToday(date)) return `Today · ${formatTime(date)}`;
    if (isYesterday(date)) return `Yesterday · ${formatTime(date)}`;
    return `${format(date, "MMM d")} · ${formatTime(date)}`;
  };

  const formatTimeRange = (log: FocusLog) => {
    const start = parseISO(log.start_time);
    const end = log.end_time
      ? parseISO(log.end_time)
      : new Date(start.getTime() + (log.duration_seconds || 0) * 1000);
    const dayPrefix = isToday(start)
      ? "Today"
      : isYesterday(start)
        ? "Yesterday"
        : format(start, "MMM d");
    return `${dayPrefix} · ${formatTime(start)} – ${formatTime(end)}`;
  };

  const isLoading = activeTab === "tasks" ? tasksLoading : logsLoading;

  const summaryText =
    activeTab === "tasks"
      ? `${matchedTasks.length} completed ${matchedTasks.length === 1 ? "task" : "tasks"}`
      : `${matchedLogs.length} focus ${matchedLogs.length === 1 ? "session" : "sessions"}`;

  return (
    <ResponsiveDialogContent
      showClose={false}
      className={
        isMobile
          ? "max-h-[70dvh] flex flex-col p-0 overflow-hidden"
          : "max-w-md max-h-[70dvh] flex flex-col p-0 overflow-hidden border border-border/80 bg-background shadow-none"
      }
    >
      <div className="flex flex-row items-center justify-between border-b border-border/80 px-4 py-3 sm:px-6 sm:py-4 shrink-0 gap-3">
        <div className="min-w-0">
          <ResponsiveDialogTitle className="flex items-center gap-2 truncate">
            {activeTab === "tasks" ? (
              <CheckCircle2
                className="h-4 w-4 text-foreground/70 shrink-0"
                strokeWidth={2.25}
              />
            ) : (
              <Clock
                className="h-4 w-4 text-foreground/70 shrink-0"
                strokeWidth={2.25}
              />
            )}
            <span className="type-h2 truncate">{target.title}</span>
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-xs font-mono tabular-nums text-muted-foreground mt-0.5">
            {isLoading ? "Loading..." : summaryText}
          </ResponsiveDialogDescription>
        </div>

        <ResponsiveDialogClose asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            className={cn(
              "text-muted-foreground hover:text-foreground shrink-0",
              isMobile ? "h-10 w-10" : "h-9 w-9 rounded-sm",
            )}
          >
            <X
              className={isMobile ? "h-5 w-5" : "h-4 w-4"}
              strokeWidth={2.25}
            />
          </Button>
        </ResponsiveDialogClose>
      </div>

      {hasMultipleTabs && (
        <div className="px-4 py-2.5 sm:px-6 sm:py-3 border-b border-border/80 bg-secondary/10 shrink-0">
          <Tabs
            value={activeTab}
            onValueChange={(value) =>
              setSelectedTab(value as StatsDrilldownTab)
            }
          >
            <TabsList className="w-full grid grid-cols-2" size="sm">
              <TabsTrigger value="tasks" className="text-xs">
                Tasks
                <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                  {matchedTasks.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="sessions" className="text-xs">
                Focus sessions
                <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                  {matchedLogs.length}
                </span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      )}

      <div
        className={cn(
          "flex-1 min-h-0 overflow-y-auto px-3 py-2 scrollbar-hide",
          isMobile && "pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
        )}
      >
        {isLoading ? (
          <div className="space-y-2 p-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="flex items-center gap-3 p-3 rounded-lg border border-border/80 bg-secondary/30"
              >
                <Skeleton className="h-4 w-4 rounded-sm shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4 rounded" />
                  <Skeleton className="h-3 w-1/3 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : activeTab === "tasks" ? (
          matchedTasks.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No completed tasks"
              description="No completed tasks match this selection."
              className="py-8"
            />
          ) : (
            <ul className="space-y-1">
              {matchedTasks.map((task) => {
                const project = task.project_id
                  ? projectById.get(task.project_id)
                  : undefined;

                return (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className="w-full text-left flex items-start gap-3 py-2.5 px-3 rounded-lg hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors cursor-pointer"
                    >
                      <CheckCircle2
                        className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0"
                        strokeWidth={2.25}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground leading-snug truncate">
                          <ReadableText text={task.content} />
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-xs font-mono tabular-nums text-muted-foreground">
                          {task.completed_at && (
                            <span>{formatTimestamp(task.completed_at)}</span>
                          )}
                          {project?.name && (
                            <span className="inline-flex items-center gap-1 font-sans">
                              <span
                                aria-hidden="true"
                                className="h-2 w-2 rounded-[2px] shrink-0"
                                style={{
                                  backgroundColor:
                                    project.color ||
                                    "hsl(var(--muted-foreground))",
                                }}
                              />
                              <span className="truncate max-w-[140px]">
                                <ReadableText text={project.name} />
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                      {task.priority && task.priority < 4 && (
                        <span className="text-[10px] font-mono tabular-nums font-medium px-1.5 py-0.5 rounded border border-border bg-secondary text-muted-foreground shrink-0">
                          P{task.priority}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : matchedLogs.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="No focus sessions"
            description="No focus sessions were recorded in this window."
            className="py-8"
          />
        ) : (
          <ul className="space-y-1">
            {matchedLogs.map((log) => {
              const title = resolveFocusSessionTitle(
                log,
                taskTitleById,
                habitNameById,
              );
              return (
                <li
                  key={log.id}
                  className="flex items-start justify-between gap-3 py-2.5 px-3 rounded-lg hover:bg-muted/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <Clock
                      className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0"
                      strokeWidth={2.25}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground leading-snug truncate">
                        <ReadableText text={title} />
                      </p>
                      <p className="text-xs font-mono tabular-nums text-muted-foreground mt-1">
                        {formatTimeRange(log)}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-medium text-foreground/80 bg-secondary border border-border px-2 py-0.5 rounded-md shrink-0">
                    {formatFocusMinutes(log.duration_seconds || 0)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ResponsiveDialogContent>
  );
}
