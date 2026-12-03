"use client";

import { useMemo } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CalendarDays, Inbox, PanelLeftClose } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTasks } from "@/lib/hooks/useTasks";
import { partitionTaskRailTasks } from "@/lib/calendar/task-rail";
import type { Task } from "@/lib/types/task";
import { cn } from "@/lib/utils";

interface CalendarTaskRailProps {
  selectedTaskId?: string | null;
  onSelectTask?: (taskId: string) => void;
  onClose: () => void;
  className?: string;
}

interface RailSectionProps {
  title: string;
  emptyLabel: string;
  icon: React.ReactNode;
  tasks: Task[];
  selectedTaskId?: string | null;
  onSelectTask?: (taskId: string) => void;
  testId: string;
}

function DraggableRailTask({
  task,
  isSelected,
  onSelectTask,
}: {
  task: Task;
  isSelected: boolean;
  onSelectTask?: (taskId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `rail-task:${task.id}`,
    data: { type: "rail-task", task },
  });

  return (
    <li>
      <button
        ref={setNodeRef}
        type="button"
        data-testid={`calendar-task-rail-item-${task.id}`}
        data-task-id={task.id}
        onClick={() => onSelectTask?.(task.id)}
        {...listeners}
        {...attributes}
        className={cn(
          "w-full text-left px-2.5 py-2 rounded-lg border text-xs transition-seijaku-fast cursor-grab active:cursor-grabbing touch-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isDragging && "opacity-40",
          isSelected
            ? "bg-accent border-border text-foreground font-medium"
            : "bg-card/60 border-border/60 text-foreground/90 hover:bg-accent/70 hover:border-border",
        )}
      >
        <span className="line-clamp-2 leading-snug">
          {task.content || "Untitled task"}
        </span>
      </button>
    </li>
  );
}

function RailSection({
  title,
  emptyLabel,
  icon,
  tasks,
  selectedTaskId,
  onSelectTask,
  testId,
}: RailSectionProps) {
  return (
    <section data-testid={testId} className="space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          {icon}
          <span>{title}</span>
        </div>
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {tasks.length}
        </span>
      </div>

      {tasks.length === 0 ? (
        <p className="px-2 py-2 text-xs text-muted-foreground/80">
          {emptyLabel}
        </p>
      ) : (
        <ul className="space-y-1">
          {tasks.map((task) => (
            <DraggableRailTask
              key={task.id}
              task={task}
              isSelected={selectedTaskId === task.id}
              onSelectTask={onSelectTask}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function CalendarTaskRail({
  selectedTaskId,
  onSelectTask,
  onClose,
  className,
}: CalendarTaskRailProps) {
  const { data: tasks = [], isLoading } = useTasks({
    projectId: "all",
    showCompleted: false,
  });

  const { today, unscheduled } = useMemo(
    () => partitionTaskRailTasks(tasks),
    [tasks],
  );

  return (
    <aside
      aria-label="Calendar task rail"
      data-testid="calendar-task-rail"
      data-calendar-task-rail="true"
      className={cn(
        "flex flex-col h-full w-full bg-background border-r border-border",
        className,
      )}
    >
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-border/70 shrink-0">
        <span className="text-xs font-semibold tracking-tight text-foreground">
          Tasks
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Collapse task rail"
          onClick={onClose}
          className="h-7 w-7 rounded-md text-muted-foreground hover:text-foreground"
        >
          <PanelLeftClose className="h-4 w-4" strokeWidth={2.25} />
        </Button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-5">
        {isLoading ? (
          <p className="px-1 text-xs text-muted-foreground">Loading tasks…</p>
        ) : (
          <>
            <RailSection
              title="Today"
              emptyLabel="No untimed tasks for today"
              icon={<CalendarDays className="h-3.5 w-3.5" strokeWidth={2.25} />}
              tasks={today}
              selectedTaskId={selectedTaskId}
              onSelectTask={onSelectTask}
              testId="calendar-task-rail-today"
            />
            <RailSection
              title="Unscheduled"
              emptyLabel="No unscheduled tasks"
              icon={<Inbox className="h-3.5 w-3.5" strokeWidth={2.25} />}
              tasks={unscheduled}
              selectedTaskId={selectedTaskId}
              onSelectTask={onSelectTask}
              testId="calendar-task-rail-unscheduled"
            />
          </>
        )}
      </div>
    </aside>
  );
}
