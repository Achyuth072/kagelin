"use client";

import { useUiStore } from "@/lib/store/uiStore";

import React, { memo, useState, useEffect } from "react";
import { Check, Moon, Sun, Sunrise } from "lucide-react";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { GroupedVirtuoso } from "react-virtuoso";
import { TaskItem } from "./TaskItem";
import SortableListTaskCard from "./SortableListTaskCard";
import type { Task, Project } from "@/lib/types/task";
import type { ProcessedTasks, TaskGroup } from "@/lib/hooks/useTaskViewData";
import { cn } from "@/lib/utils";
import { isSwipeHintDismissed, dismissSwipeHint } from "@/lib/utils/swipeHint";

// Avoids virtualization overhead on small lists while keeping long grouped lists fast.
const VIRTUALIZATION_THRESHOLD = 50;

function DroppableContainer({
  id,
  children,
  className,
}: {
  id: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={className}>
      {children}
    </div>
  );
}

function SectionHeader({
  title,
  count,
  icon,
  variant = "default",
}: {
  title: string;
  count?: number;
  icon?: React.ReactNode;
  variant?: "default" | "muted";
}) {
  return (
    <div className="flex items-baseline gap-2 px-1 mb-2">
      <h3
        className={cn(
          "type-h3 tracking-tight",
          variant === "muted" ? "text-muted-foreground" : "text-foreground/70",
        )}
      >
        {icon && (
          <span className="mr-1.5 inline-flex align-middle">{icon}</span>
        )}
        {title}
      </h3>
      {count !== undefined && (
        <span className="type-micro text-muted-foreground font-medium">
          ({count})
        </span>
      )}
    </div>
  );
}

interface TaskListViewProps {
  processedTasks: ProcessedTasks;
  activeTasks: Task[];
  morningTasks?: Task[];
  afternoonTasks?: Task[];
  eveningTasks: Task[];
  groupTasks: TaskGroup[] | null;
  handleTaskClick: (task: Task, event?: React.MouseEvent) => void;
  onLongPressSelect?: (taskId: string) => void;
  keyboardSelectedId: string | null;
  inspectedTaskId?: string | null;
  selectedIds?: Set<string>;
  isDndActive?: boolean;
  isDndDisabled?: boolean;
  scrollParent?: HTMLDivElement | null;
  projectsMap: Map<string, Project>;
  isDesktop: boolean;
  triggerHaptic: (signature?: "tick" | "toggle" | "thud" | "success") => void;
  setActiveTaskId: (taskId: string) => void;
  onAddTask?: () => void;
}

function TaskListViewBase({
  processedTasks,
  activeTasks,
  morningTasks = [],
  afternoonTasks = [],
  eveningTasks,
  groupTasks,
  handleTaskClick,
  onLongPressSelect,
  keyboardSelectedId,
  inspectedTaskId = null,
  selectedIds,
  isDndActive,
  isDndDisabled = false,
  scrollParent,
  projectsMap,
  isDesktop,
  triggerHaptic,
  setActiveTaskId,
  onAddTask,
}: TaskListViewProps) {
  const { completed } = processedTasks;
  const groups = groupTasks;
  const active = activeTasks;
  const morning = morningTasks;
  const afternoon = afternoonTasks;
  const evening = eveningTasks;

  const activeIds = active.map((t) => t.id);
  const dayPartSections = [
    {
      id: "morning-section",
      title: "Morning",
      tasks: morning,
      icon: <Sunrise className="h-4 w-4" strokeWidth={2.25} />,
      placeholder: "Drop here for morning",
    },
    {
      id: "afternoon-section",
      title: "Afternoon",
      tasks: afternoon,
      icon: <Sun className="h-4 w-4" strokeWidth={2.25} />,
      placeholder: "Drop here for afternoon",
    },
    {
      id: "evening-section",
      title: "Evening",
      tasks: evening,
      icon: <Moon className="h-4 w-4" strokeWidth={2.25} />,
      placeholder: "Drop here for evening",
    },
  ].filter((section) => section.tasks.length > 0 || Boolean(isDndActive));
  const hasAnyDayPartTasks =
    morning.length > 0 || afternoon.length > 0 || evening.length > 0;

  const [hintTaskId, setHintTaskId] = useState<string | null>(null);

  useEffect(() => {
    if (isDesktop || isSwipeHintDismissed()) return;
    const firstActiveTask =
      active.find((t) => !t.is_completed) ??
      groups?.flatMap((g) => g.tasks).find((t) => !t.is_completed);
    if (firstActiveTask) {
      setHintTaskId(firstActiveTask.id);
    }
  }, [isDesktop, active, groups]);

  const handleHintShown = () => {
    dismissSwipeHint();
    setHintTaskId(null);
  };

  const renderSortableTask = (task: Task) => {
    const project = projectsMap?.get?.(task.project_id || "inbox");
    return (
      <SortableListTaskCard
        key={task.id}
        task={task}
        onSelect={handleTaskClick}
        onLongPressSelect={onLongPressSelect}
        isKeyboardSelected={task.id === keyboardSelectedId}
        isInspected={task.id === inspectedTaskId}
        isMultiSelected={selectedIds?.has(task.id) ?? false}
        isDndActive={isDndActive}
        isDndDisabled={isDndDisabled}
        project={project}
        isDesktop={isDesktop}
        triggerHaptic={triggerHaptic}
        setActiveTaskId={setActiveTaskId}
        shouldShowHint={task.id === hintTaskId}
        onHintShown={task.id === hintTaskId ? handleHintShown : undefined}
      />
    );
  };

  const quietChrome = useUiStore((s) => s.quietChrome);
  const totalGroupedTasks =
    groups?.reduce((acc, g) => acc + g.tasks.length, 0) ?? 0;
  const shouldVirtualizeGroups =
    groups != null && totalGroupedTasks >= VIRTUALIZATION_THRESHOLD;

  const flattenedGroupTasks =
    shouldVirtualizeGroups && groups ? groups.flatMap((g) => g.tasks) : [];
  const flattenedGroupIds = flattenedGroupTasks.map((t) => t.id);

  const groupCounts =
    shouldVirtualizeGroups && groups ? groups.map((g) => g.tasks.length) : [];

  return (
    <div
      className="px-4 md:px-6 pb-20 md:pb-[calc(4.5rem+var(--offline-pill-offset,0px))] flex flex-col gap-8 touch-manipulation max-w-4xl xl:max-w-none"
      data-testid="task-list-container"
      data-spotlight={
        quietChrome && Boolean(keyboardSelectedId) ? "active" : undefined
      }
    >
      {groups && shouldVirtualizeGroups && (
        <SortableContext
          id="grouped-tasks"
          items={flattenedGroupIds}
          strategy={verticalListSortingStrategy}
        >
          <GroupedVirtuoso
            customScrollParent={scrollParent ?? undefined}
            groupCounts={groupCounts}
            data={flattenedGroupTasks}
            computeItemKey={(index, item) =>
              item ? (item as Task).id : `group-${index}`
            }
            groupContent={(groupIndex) => {
              const group = groups[groupIndex];
              if (!group) return null;
              return (
                <DroppableContainer
                  id={group.title}
                  className="bg-background pt-4 pb-2 z-10"
                >
                  <SectionHeader
                    title={group.title}
                    count={group.tasks.length}
                  />
                </DroppableContainer>
              );
            }}
            itemContent={(_index, _groupIndex, task) => (
              <div className="rounded-xl border border-border bg-card overflow-hidden mb-1 [&_[data-task-row]]:border-b-transparent">
                {renderSortableTask(task)}
              </div>
            )}
          />
        </SortableContext>
      )}

      {groups &&
        !shouldVirtualizeGroups &&
        groups.map((group: TaskGroup) => {
          const groupTaskIds = group.tasks.map((t: Task) => t.id);
          return (
            <section key={group.title} className="first:mt-2">
              <SectionHeader title={group.title} count={group.tasks.length} />
              <SortableContext
                id={group.title}
                items={groupTaskIds}
                strategy={verticalListSortingStrategy}
              >
                <DroppableContainer
                  id={group.title}
                  className="flex flex-col gap-0 rounded-xl border border-border bg-card overflow-hidden [&>*:last-child_[data-task-row]]:border-b-transparent"
                >
                  {group.tasks.map((task: Task) => renderSortableTask(task))}
                </DroppableContainer>
              </SortableContext>
            </section>
          );
        })}

      {!groups &&
      active.length === 0 &&
      !hasAnyDayPartTasks &&
      !isDndActive &&
      completed.length > 0 ? (
        <div className="my-4 rounded-xl border border-border bg-card px-4 py-6 sm:px-6 sm:py-8 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-secondary">
            <Check
              className="h-5 w-5 text-muted-foreground"
              strokeWidth={2.25}
            />
          </div>
          <h3 className="text-base font-medium tracking-tight text-foreground">
            All clear for now.
          </h3>
          <p className="mt-1.5 font-mono text-xs tabular-nums text-muted-foreground">
            {completed.length} {completed.length === 1 ? "task" : "tasks"}{" "}
            finished · Leave when you&apos;re done.
          </p>
          {onAddTask && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("toggle");
                onAddTask();
              }}
              className="mt-4 inline-flex h-9 min-h-[36px] items-center justify-center rounded-lg border border-border bg-secondary px-3.5 text-sm font-medium text-foreground hover:bg-accent active:scale-[0.98] transition-[color,background-color,border-color,transform] duration-150 touch-manipulation"
            >
              Add another task
            </button>
          )}
        </div>
      ) : (
        !groups && (
          <section className="first:mt-2">
            <SortableContext
              id="active-section"
              items={activeIds}
              strategy={verticalListSortingStrategy}
            >
              <DroppableContainer id="active-section" className="flex flex-col">
                <div className="flex flex-col gap-0 rounded-xl border border-border bg-card overflow-hidden [&>*:last-child_[data-task-row]]:border-b-transparent">
                  {active.map((task) => renderSortableTask(task))}
                </div>
              </DroppableContainer>
            </SortableContext>
          </section>
        )
      )}

      {!groups &&
        dayPartSections.map((section) => (
          <section
            key={section.id}
            className={cn(
              "transition-all duration-300",
              section.tasks.length === 0 && "opacity-40 hover:opacity-100",
            )}
          >
            <SectionHeader
              title={section.title}
              count={
                section.tasks.length > 0 ? section.tasks.length : undefined
              }
              icon={section.icon}
            />
            <SortableContext
              id={section.id}
              items={section.tasks.map((t) => t.id)}
              strategy={verticalListSortingStrategy}
            >
              <DroppableContainer id={section.id} className="flex flex-col">
                <div className="flex flex-col gap-0 rounded-xl border border-border bg-card overflow-hidden [&>*:last-child_[data-task-row]]:border-b-transparent">
                  {section.tasks.map((task) => renderSortableTask(task))}
                  {section.tasks.length === 0 && (
                    <div className="h-12 flex items-center justify-center border-2 border-dashed border-primary/20 rounded-xl mx-1">
                      <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                        {section.placeholder}
                      </span>
                    </div>
                  )}
                </div>
              </DroppableContainer>
            </SortableContext>
          </section>
        ))}

      {completed.length > 0 && (
        <section className="mt-4">
          <SectionHeader
            title="Completed"
            count={completed.length}
            variant="muted"
          />
          <div className="flex flex-col gap-0 rounded-xl border border-border bg-card overflow-hidden [&>*:last-child_[data-task-row]]:border-b-transparent">
            {completed.map((task) => {
              const project = projectsMap?.get?.(task.project_id || "inbox");
              return (
                <TaskItem
                  key={task.id}
                  task={task}
                  onSelect={handleTaskClick}
                  onLongPressSelect={onLongPressSelect}
                  isKeyboardSelected={task.id === keyboardSelectedId}
                  isInspected={task.id === inspectedTaskId}
                  isMultiSelected={selectedIds?.has(task.id) ?? false}
                  isDndActive={isDndActive}
                  project={project}
                  isDesktop={isDesktop}
                  triggerHaptic={triggerHaptic}
                  setActiveTaskId={setActiveTaskId}
                />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export const TaskListView = memo(TaskListViewBase);
