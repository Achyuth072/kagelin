"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { format, parseISO } from "date-fns";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  defaultAnnouncements,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { HabitWithEntries } from "@/lib/hooks/useHabits";
import { useReorderHabits } from "@/lib/hooks/useHabitMutations";
import { useUiStore } from "@/lib/store/uiStore";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { computeReorderPairs } from "@/lib/utils/habit-dnd";
import { getHabitIcon } from "@/components/habits/shared/HabitIconPicker";
import {
  getRollingDays,
  type RollingDay,
  type RollingHorizon,
} from "@/lib/utils/habit-rolling";
import { deriveHabitsContextSummary } from "@/lib/utils/habitContext";
import { cn } from "@/lib/utils";
import { HabitCompactRow, HORIZON_STRIP_CLASSES } from "./HabitCompactRow";
import { SortableHabitCompactRow } from "./SortableHabitCompactRow";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";

// Suppress dnd-kit's built-in per-onDragOver a11y announcement (fires at
// drag-over frequency by default) — keep start/end/cancel. See TaskList.tsx.
const dndAnnouncements = {
  ...defaultAnnouncements,
  onDragOver: () => undefined,
};

interface HabitCompactListProps {
  habits: HabitWithEntries[];
  onEditHabit: (habit: HabitWithEntries) => void;
  onViewInsights?: (habit: HabitWithEntries) => void;
  selectedHabitId?: string | null;
  rowAction?: "edit" | "insights";
}

const FILTER_BUTTON_BASE_CLASS =
  "relative px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors motion-reduce:transition-none before:absolute before:-inset-y-2 before:-inset-x-0.5 before:content-['']";

function horizonForWidth(width: number): RollingHorizon {
  if (width >= 1160) return 21;
  if (width >= 820) return 14;
  return 7;
}

/**
 * Timeline Matrix compact view (Ink & Matte ledger):
 * - Folio-continuous container with synchronized adaptive timeline header (7d / 14d / 21d) on desktop.
 * - Desktop: 28px × 28px squircle cells (w-[236px] / w-[470px] / w-[708px]) with 6px (gap-1.5) tactile gaps.
 * - Mobile: Full-width synchronized 7-day column strip with 32px tap tiles.
 * - Drag-to-reorder via dnd-kit hybrid (desktop left-edge handle, mobile long-press).
 */
function CompactHeaderDayCells({ days }: { days: RollingDay[] }) {
  return (
    <>
      {days.map((d) => {
        const dateNum = format(parseISO(d.date), "d");
        return (
          <div
            key={d.date}
            data-today={d.isToday ? "true" : undefined}
            className={cn(
              "flex flex-col items-center justify-center leading-none py-1 rounded-md transition-colors",
              d.isToday
                ? "bg-foreground text-background font-semibold px-1 py-0.5"
                : "text-muted-foreground",
            )}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider">
              {d.weekdayLabel}
            </span>
            <span className="text-xs font-mono tabular-nums font-semibold mt-0.5">
              {dateNum}
            </span>
          </div>
        );
      })}
    </>
  );
}

export function HabitCompactList({
  habits,
  onEditHabit,
  onViewInsights,
  selectedHabitId = null,
  rowAction = "edit",
}: HabitCompactListProps) {
  const isDesktop = useUiStore((s) => s.isDesktop);
  const isSmUp = useMediaQuery("(min-width: 640px)");
  const { trigger: triggerHaptic } = useHaptic();
  const reorderMutation = useReorderHabits();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending">("all");
  // Holds local order across the reorder mutation's async cache update, until
  // onSettled fires — prevents the list snapping back to server order.
  const [lockLocal, setLockLocal] = useState(false);
  // Only read while dragging/locked; seeded on drag start. Outside that window
  // displayHabits falls through to the source `habits`, so no effect sync.
  const [localHabits, setLocalHabits] = useState<HabitWithEntries[]>(habits);

  const containerRef = useRef<HTMLDivElement>(null);
  const [measuredHorizon, setMeasuredHorizon] = useState<RollingHorizon>(7);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialWidth = el.getBoundingClientRect().width;
    if (initialWidth > 0) {
      setMeasuredHorizon(horizonForWidth(initialWidth));
    }

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number" && width > 0) {
        setMeasuredHorizon(horizonForWidth(width));
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const dayCount: RollingHorizon = isDesktop ? measuredHorizon : 7;

  const now = new Date();
  const summary = deriveHabitsContextSummary(habits, now);
  const pendingCount = summary.pendingHabits.length;
  const isFiltered = !isSmUp && filter === "pending";

  const handleFilterChange = (next: "all" | "pending") => {
    if (next === filter) return;
    triggerHaptic("toggle");
    setFilter(next);
  };

  const baseHabits = activeId || lockLocal ? localHabits : habits;
  const pendingIds = isFiltered
    ? new Set(summary.pendingHabits.map((h) => h.id))
    : null;
  const displayHabits = pendingIds
    ? baseHabits.filter((h) => pendingIds.has(h.id))
    : baseHabits;
  const habitIds = displayHabits.map((h) => h.id);

  const headerDays = getRollingDays([], now, null, dayCount);
  const mobileHeaderDays = dayCount === 7 ? headerDays : headerDays.slice(-7);

  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: isDesktop
      ? { distance: 5 }
      : { delay: 250, tolerance: 5 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 250, tolerance: 5 },
  });
  const keyboardSensor = useSensor(KeyboardSensor, {
    coordinateGetter: sortableKeyboardCoordinates,
  });
  const isModalOpen = useIsAnyModalOpen();
  const isDndDisabled = isModalOpen || isFiltered;
  const sensors = useSensors(mouseSensor, touchSensor, keyboardSensor);

  // Cancel any in-flight habit reorder immediately if a modal opens mid-interaction.
  useEffect(() => {
    if (isModalOpen && activeId) {
      setActiveId(null);
      setLockLocal(false);
      setLocalHabits(habits);
    }
  }, [isModalOpen, activeId, habits]);

  const handleDragStart = (event: DragStartEvent) => {
    if (isDndDisabled) return;
    setLocalHabits(habits);
    setActiveId(event.active.id as string);
    triggerHaptic("toggle");
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      setLockLocal(false);
      setLocalHabits(habits);
      setActiveId(null);
      return;
    }

    const oldIndex = localHabits.findIndex((h) => h.id === active.id);
    const newIndex = localHabits.findIndex((h) => h.id === over.id);
    if (oldIndex === -1 || newIndex === -1) {
      setActiveId(null);
      return;
    }

    const reordered = arrayMove(localHabits, oldIndex, newIndex);
    setLocalHabits(reordered);

    // CRITICAL ORDERING: lockLocal BEFORE activeId — keeps displayHabits on the
    // local order until the optimistic cache update lands (see TaskList).
    setLockLocal(true);
    setActiveId(null);

    const pairs = computeReorderPairs(
      reordered.map((h) => h.id),
      habits,
    );
    triggerHaptic("thud");
    reorderMutation.mutate(pairs, {
      onSettled: () => setLockLocal(false),
    });
  };

  const activeHabit = activeId
    ? displayHabits.find((h) => h.id === activeId)
    : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      accessibility={{ announcements: dndAnnouncements }}
      // WhileDragging measures the same as Always during a drag; Always
      // additionally re-measures on every droppable registry mutation while
      // idle, which is pure overhead for this flat single-list case.
      measuring={{ droppable: { strategy: MeasuringStrategy.WhileDragging } }}
    >
      <div
        ref={containerRef}
        data-testid="compact-ledger-container"
        className="w-full max-w-7xl flex flex-col rounded-xl border border-border bg-card overflow-x-clip"
      >
        {/* Synchronized Timeline Header */}
        <div className="flex items-center justify-between gap-x-3 px-4 py-2.5 bg-secondary border-b border-border rounded-t-xl select-none">
          {/* Mobile (<640px) Today Summary Strip & All | Pending Filter */}
          <div
            data-testid="mobile-summary-strip"
            className="flex sm:hidden items-center justify-between gap-2 w-full min-w-0"
          >
            <div className="flex items-center gap-2 min-w-0 text-[11px] font-mono tabular-nums text-muted-foreground">
              <span className="font-medium text-foreground">
                {summary.doneTodayCount}/{habits.length} done
              </span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span>Avg {summary.averageScore}%</span>
            </div>

            <div
              role="group"
              aria-label="Filter habits"
              className="inline-flex items-center rounded-lg bg-card border border-border p-0.5 shrink-0"
            >
              <button
                type="button"
                aria-pressed={filter === "all"}
                onClick={() => handleFilterChange("all")}
                className={cn(
                  FILTER_BUTTON_BASE_CLASS,
                  filter === "all"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                All
              </button>
              <button
                type="button"
                aria-pressed={filter === "pending"}
                onClick={() => handleFilterChange("pending")}
                className={cn(
                  FILTER_BUTTON_BASE_CLASS,
                  "inline-flex items-center gap-1",
                  filter === "pending"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>Pending</span>
                {pendingCount > 0 && (
                  <span className="font-mono tabular-nums text-[10px] opacity-80">
                    {pendingCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Desktop (sm+) Header */}
          <div className="hidden sm:flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-semibold tracking-tight uppercase text-foreground">
              Habits
            </span>
            <span className="text-[11px] font-mono font-medium bg-card border border-border text-muted-foreground px-2 py-0.5 rounded-full tabular-nums">
              {summary.doneTodayCount} of {habits.length} done today
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-x-3 shrink-0">
            <div
              data-testid="desktop-timeline-header"
              className={cn(
                "grid gap-1.5 text-center",
                HORIZON_STRIP_CLASSES[dayCount].header,
              )}
            >
              <CompactHeaderDayCells days={headerDays} />
            </div>
            {/* Spacer matching row's onViewInsights button (w-7) for column alignment */}
            {onViewInsights && <div className="w-7 shrink-0" />}
          </div>
        </div>

        <div
          data-testid="mobile-timeline-header"
          className="sm:hidden sticky top-0 z-20 grid grid-cols-7 gap-1.5 px-4 py-1.5 border-b border-border bg-secondary text-center select-none"
        >
          <CompactHeaderDayCells days={mobileHeaderDays} />
        </div>

        {isFiltered && displayHabits.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-8 text-center bg-card rounded-b-xl">
            <p className="text-sm font-medium text-foreground">
              All caught up for today
            </p>
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="px-3 py-1.5 rounded-lg border border-border bg-secondary text-xs font-medium text-foreground hover:bg-muted transition-colors motion-reduce:transition-none"
            >
              Show all
            </button>
          </div>
        ) : (
          <SortableContext
            items={habitIds}
            strategy={verticalListSortingStrategy}
          >
            <div className="divide-y divide-border rounded-b-xl overflow-hidden">
              {displayHabits.map((habit) => (
                <SortableHabitCompactRow
                  key={habit.id}
                  habit={habit}
                  icon={getHabitIcon(habit.icon)}
                  onEdit={() => onEditHabit(habit)}
                  onViewInsights={
                    onViewInsights ? () => onViewInsights(habit) : undefined
                  }
                  isDesktop={isDesktop}
                  dayCount={dayCount}
                  isSelected={selectedHabitId === habit.id}
                  isDndDisabled={isDndDisabled}
                  rowAction={rowAction}
                />
              ))}
            </div>
          </SortableContext>
        )}
      </div>

      {typeof document !== "undefined" &&
        createPortal(
          <DragOverlay
            dropAnimation={{
              duration: 0,
              sideEffects: defaultDropAnimationSideEffects({
                styles: { active: { opacity: "0.5" } },
              }),
            }}
          >
            {activeHabit && (
              <div className="overflow-hidden rounded-xl border border-border bg-card opacity-90 shadow-sm">
                <HabitCompactRow
                  habit={activeHabit}
                  icon={getHabitIcon(activeHabit.icon)}
                  isDesktop={isDesktop}
                  dayCount={dayCount}
                />
              </div>
            )}
          </DragOverlay>,
          document.body,
        )}
    </DndContext>
  );
}
