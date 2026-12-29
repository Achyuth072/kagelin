"use client";

import { X } from "lucide-react";
import { EventView } from "./EventView";
import { TaskDetailPanel } from "@/components/tasks/TaskDetailPanel";
import { HabitDetailPanel } from "@/components/habits/HabitDetailPanel";
import { DailyNoteInspectorContent } from "@/components/notes/DailyNoteInspector";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import type { CalendarEventUI } from "@/lib/types/calendar-event";
import type { Habit } from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";

export type CalendarInspectorItem =
  | { kind: "event"; event: CalendarEventUI }
  | { kind: "task"; task: Task }
  | { kind: "habit"; habit: Habit; date?: string }
  | { kind: "daily-note"; date: string };

export interface CalendarInspectorPanelProps {
  item: CalendarInspectorItem | null;
  onClose: () => void;
}

export function CalendarInspectorPanel({
  item,
  onClose,
}: CalendarInspectorPanelProps) {
  const { trigger } = useHaptic();
  const isAnyModalOpen = useIsAnyModalOpen();

  return (
    <div className="h-full w-full rounded-xl border border-border/80 bg-card overflow-hidden shadow-sm">
      {item?.kind === "task" ? (
        <TaskDetailPanel task={item.task} onClose={onClose} />
      ) : item?.kind === "habit" ? (
        <HabitDetailPanel
          habit={item.habit}
          entryDate={item.date}
          onClose={onClose}
        />
      ) : item?.kind === "daily-note" ? (
        <DailyNoteInspectorContent
          date={item.date}
          closeDisabled={isAnyModalOpen}
          onClose={() => {
            if (isAnyModalOpen) return;
            trigger("tick");
            onClose();
          }}
        />
      ) : item?.kind === "event" ? (
        <div className="flex flex-col h-full bg-card">
          <div className="shrink-0 flex items-center justify-end gap-2 px-4 pt-3">
            <button
              type="button"
              disabled={isAnyModalOpen}
              onClick={() => {
                if (isAnyModalOpen) return;
                trigger("tick");
                onClose();
              }}
              className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground bg-secondary hover:bg-secondary/80 border border-border/80 transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none"
              aria-label="Close event details"
            >
              <X className="h-5 w-5 opacity-80" strokeWidth={2.25} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden">
            <EventView
              open={true}
              event={item.event}
              onClose={onClose}
              layout="panel"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
