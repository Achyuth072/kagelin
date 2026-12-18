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
import { SyncIndicator } from "@/components/ui/SyncIndicator";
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

  return (
    <div className="flex items-center gap-2.5 sm:gap-3 w-full md:w-auto md:max-w-full md:ml-auto min-w-0 overflow-x-auto scrollbar-hide touch-pan-x">
      {/* Desktop only — on mobile the spinner lives in the top Header bar */}
      <span className="hidden md:flex items-center">
        <SyncIndicator />
      </span>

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
            className="relative h-9 sm:h-8 min-w-10 sm:min-w-9 px-2.5 data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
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
            className="relative h-9 sm:h-8 min-w-10 sm:min-w-9 px-2.5 data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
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
          "flex items-center h-10 bg-secondary/10 hover:bg-secondary/15 border border-border/40 transition-colors duration-100 shadow-none shrink-0 md:shrink md:min-w-0",
          isFilterActive
            ? "pl-1 pr-1.5 rounded-lg"
            : "w-10 justify-center rounded-lg",
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Filter and sort options"
              className={cn(
                "p-0 hover:bg-accent shrink-0 transition-colors h-9 w-9 sm:h-8 sm:w-8 rounded-md",
                !isFilterActive && "hover:bg-transparent",
              )}
              onPointerDown={() => trigger("toggle")}
            >
              <ListFilter
                className={cn(
                  "h-4 w-4",
                  isFilterActive ? "text-brand" : "text-foreground/70",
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
            <div className="w-[1px] h-3.5 bg-border/40 shrink-0" />

            {currentSort !== "date" && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-foreground/5 text-[13px] font-medium text-foreground/90 shrink-0">
                <ArrowUpDown
                  className="h-3.5 w-3.5 opacity-60 shrink-0"
                  strokeWidth={2.25}
                />
                <span className="whitespace-nowrap">
                  {SORT_LABELS[currentSort]}
                </span>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    trigger("toggle");
                    handleSortChange("date");
                  }}
                  aria-label="Clear sort"
                  className="hover:bg-foreground/10 rounded-sm p-0.5 transition-colors shrink-0 ml-0.5"
                >
                  <Plus
                    className="h-3.5 w-3.5 rotate-45 opacity-50"
                    strokeWidth={2.25}
                  />
                </button>
              </div>
            )}

            {currentGroup !== "none" && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-foreground/5 text-[13px] font-medium text-foreground/90 shrink-0">
                <SquareStack
                  className="h-3.5 w-3.5 opacity-60 shrink-0"
                  strokeWidth={2.25}
                />
                <span className="whitespace-nowrap">
                  {GROUP_LABELS[currentGroup]}
                </span>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    trigger("toggle");
                    handleGroupChange("none");
                  }}
                  aria-label="Clear grouping"
                  className="hover:bg-foreground/10 rounded-sm p-0.5 transition-colors shrink-0 ml-0.5"
                >
                  <Plus
                    className="h-3.5 w-3.5 rotate-45 opacity-50"
                    strokeWidth={2.25}
                  />
                </button>
              </div>
            )}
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
        className="hidden md:flex h-9 items-center gap-2 rounded-lg bg-secondary hover:bg-secondary/80 border border-border px-2 lg:px-3 text-[13px] font-medium"
      >
        <CheckCircle2
          className="h-4 w-4 text-foreground/70"
          strokeWidth={2.25}
        />
        <span className="hidden lg:inline">Completed</span>
      </Button>

      <Button
        size="sm"
        onClick={() => {
          onNewTask?.();
        }}
        className="hidden md:flex h-9 items-center gap-2 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none shadow-sm shadow-brand/10 transition-seijaku shrink-0 px-2.5 lg:px-4 text-[13px] font-semibold"
      >
        <Plus className="h-4 w-4" strokeWidth={2.25} />
        <span className="hidden lg:inline">New Task</span>
      </Button>
    </div>
  );
}

export const TasksPageHeader = memo(TasksPageHeaderBase);
