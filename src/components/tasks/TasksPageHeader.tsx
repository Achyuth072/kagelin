"use client";

import { memo, useState, useEffect } from "react";
import {
  CheckCircle2,
  ListFilter,
  Plus,
  KanbanSquare,
  List,
  ArrowUpDown,
  SquareStack,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogWinPopover } from "@/components/tasks/LogWinPopover";
import { useCompletedTasks } from "@/components/CompletedTasksProvider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  GroupOption,
  SortOption,
  TaskViewMode,
  GROUP_LABELS,
  SORT_LABELS,
} from "@/lib/types/sorting";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useShortcutTips } from "@/lib/hooks/useShortcutTips";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import * as m from "motion/react-m";
import { SEIJAKU_SPRING_FAST } from "@/lib/motion";

interface TasksPageHeaderProps {
  currentSort: SortOption;
  currentGroup: GroupOption;
  viewMode: TaskViewMode;
  onSortChange: (sort: SortOption) => void;
  onGroupChange: (group: GroupOption) => void;
  onViewModeChange: (mode: TaskViewMode) => void;
  onNewTask?: () => void;
}

function TasksPageHeaderBase({
  currentSort,
  currentGroup,
  viewMode,
  onSortChange,
  onGroupChange,
  onViewModeChange,
  onNewTask,
}: TasksPageHeaderProps) {
  const [activeView, setActiveView] = useState(viewMode);
  useEffect(() => {
    setActiveView(viewMode);
  }, [viewMode]);

  const { openSheet } = useCompletedTasks();
  const { trigger } = useHaptic();
  const { recordMouseAction } = useShortcutTips();

  // O(1) zustand writes — useTransition would only add scheduler latency here.
  const handleSortChange = (sort: SortOption) => {
    onSortChange(sort);
  };

  const handleGroupChange = (group: GroupOption) => {
    onGroupChange(group);
  };

  const isFilterActive = currentSort !== "date" || currentGroup !== "none";
  const activeFilters = [
    ...(currentSort !== "date"
      ? [
          {
            key: "sort",
            Icon: ArrowUpDown,
            label: SORT_LABELS[currentSort],
            clearLabel: "Clear sort",
            onClear: () => handleSortChange("date"),
          },
        ]
      : []),
    ...(currentGroup !== "none"
      ? [
          {
            key: "group",
            Icon: SquareStack,
            label: GROUP_LABELS[currentGroup],
            clearLabel: "Clear grouping",
            onClear: () => handleGroupChange("none"),
          },
        ]
      : []),
  ];

  return (
    <div className="flex items-center gap-2.5 sm:gap-3 w-full md:w-auto md:max-w-full md:ml-auto min-w-0 overflow-x-auto scrollbar-hide touch-pan-x py-1.5 -my-1.5 md:py-0 md:my-0">
      <Tabs
        value={activeView}
        onValueChange={(v) => {
          const next = v as TaskViewMode;
          setActiveView(next);
          trigger("toggle");
          onViewModeChange(next);
        }}
        className="h-10 shrink-0"
      >
        <TabsList>
          <TabsTrigger
            value="list"
            className="relative min-w-9 px-2.5 before:absolute before:-inset-y-1.5 before:-inset-x-1 md:before:hidden before:content-[''] data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
            title="List View (Shift+1)"
          >
            {activeView === "list" && (
              <m.span
                layoutId="tasks-view-pill"
                transition={SEIJAKU_SPRING_FAST}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-md bg-card border border-border shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <List strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden lg:inline">List</span>
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="board"
            className="relative min-w-9 px-2.5 before:absolute before:-inset-y-1.5 before:-inset-x-1 md:before:hidden before:content-[''] data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
            title="Board View (Shift+2)"
          >
            {activeView === "board" && (
              <m.span
                layoutId="tasks-view-pill"
                transition={SEIJAKU_SPRING_FAST}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-md bg-card border border-border shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <KanbanSquare strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden lg:inline">Board</span>
            </span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div
        className={cn(
          "flex items-center h-9 bg-secondary border border-border transition-seijaku-fast shadow-none shrink-0 md:shrink md:min-w-0 rounded-lg",
          isFilterActive
            ? "pl-0.5 pr-1.5"
            : "w-9 justify-center hover:bg-accent",
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Filter and sort options"
              className={cn(
                "relative p-0 shrink-0 transition-seijaku-fast h-8 w-8 rounded-md before:absolute before:-inset-1.5 md:before:hidden before:content-['']",
                isFilterActive ? "hover:bg-accent" : "hover:bg-transparent",
              )}
              onPointerDown={() => trigger("toggle")}
            >
              <ListFilter
                className={cn(
                  "h-4 w-4",
                  isFilterActive ? "text-brand-text" : "text-muted-foreground",
                )}
                strokeWidth={2.25}
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuLabel>Sort By</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={currentSort}
              onValueChange={(v) => handleSortChange(v as SortOption)}
            >
              {Object.entries(SORT_LABELS).map(([value, label]) => (
                <DropdownMenuRadioItem
                  key={value}
                  value={value}
                  onClick={() => trigger("toggle")}
                >
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Group By</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={currentGroup}
              onValueChange={(v) => handleGroupChange(v as GroupOption)}
            >
              {Object.entries(GROUP_LABELS).map(([value, label]) => (
                <DropdownMenuRadioItem
                  key={value}
                  value={value}
                  onClick={() => trigger("toggle")}
                >
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {isFilterActive && (
          <div
            className="flex items-center gap-1.5 md:overflow-x-auto scrollbar-hide md:min-w-0 pl-1.5 pr-1.5 animate-in fade-in duration-150 flex-nowrap"
            style={{
              touchAction: "pan-x",
              overscrollBehaviorX: "contain",
              WebkitOverflowScrolling: "touch",
            }}
          >
            <div className="w-[1px] h-3.5 bg-border shrink-0" />

            {activeFilters.map(({ key, Icon, label, clearLabel, onClear }) => (
              <div
                key={key}
                className="flex items-center gap-1.5 h-7 px-2 rounded-md bg-accent border border-border-strong text-xs font-semibold text-brand-text shrink-0"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
                <span className="whitespace-nowrap">{label}</span>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    trigger("toggle");
                    onClear();
                  }}
                  aria-label={clearLabel}
                  className="hover:bg-background/50 rounded-sm p-0.5 transition-seijaku-fast shrink-0 ml-0.5 cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={2.25} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <LogWinPopover align="end" />

      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          recordMouseAction("logbook");
          openSheet();
        }}
        className="hidden md:flex h-9 w-9 lg:w-auto items-center justify-center gap-2 rounded-lg bg-secondary hover:bg-secondary/80 border border-border px-0 lg:px-3 text-[13px] font-medium"
      >
        <CheckCircle2
          className="h-4 w-4 text-muted-foreground"
          strokeWidth={2.25}
        />
        <span className="hidden lg:inline">Completed</span>
      </Button>

      <Button
        size="sm"
        onClick={() => {
          onNewTask?.();
        }}
        className="hidden md:flex h-9 w-9 lg:w-auto items-center justify-center gap-2 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none shadow-sm shadow-brand/10 transition-seijaku shrink-0 px-0 lg:px-4 text-[13px] font-semibold"
      >
        <Plus className="h-4 w-4" strokeWidth={2.25} />
        <span className="hidden lg:inline">New Task</span>
      </Button>
    </div>
  );
}

export const TasksPageHeader = memo(TasksPageHeaderBase);
