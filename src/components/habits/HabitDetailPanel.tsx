"use client";

import { useState, startTransition } from "react";
import { X } from "lucide-react";
import type { Habit } from "@/lib/types/habit";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { SheetTabToggle, type SheetTab } from "@/components/ui/SheetTabToggle";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";
import { HabitView } from "./HabitView";
import { HabitInsightsPanel } from "./HabitInsightsPanel";
import { useHabitEditorForm } from "./useHabitEditorForm";

interface HabitDetailPanelProps {
  habit: Habit | null;
  onClose?: () => void;
  initialTab?: SheetTab;
  entryDate?: string;
}

function HabitDetailPanelInner({
  habit,
  onClose,
  initialTab = "insights",
  entryDate,
}: {
  habit: Habit;
  onClose?: () => void;
  initialTab?: SheetTab;
  entryDate?: string;
}) {
  const [tab, setTab] = useState<SheetTab>(initialTab);
  const { trigger: triggerHaptic } = useHaptic();
  const isAnyModalOpen = useIsAnyModalOpen();

  const {
    habitViewProps,
    handleArchive,
    handleDelete,
    handleConfirmDelete,
    handleKeyDown,
    showDeleteDialog,
    setShowDeleteDialog,
  } = useHabitEditorForm({
    habit,
    onClose,
    closeOnSubmit: false,
  });

  return (
    <div
      className="flex flex-col h-full bg-card text-card-foreground"
      onKeyDown={handleKeyDown}
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-border/80">
        <SheetTabToggle
          value={tab}
          onValueChange={(next) => startTransition(() => setTab(next))}
          insightsLabel="Insights"
        />
        {onClose && (
          <button
            type="button"
            disabled={isAnyModalOpen}
            onClick={() => {
              if (isAnyModalOpen) return;
              triggerHaptic("tick");
              onClose();
            }}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground bg-secondary hover:bg-secondary/80 border border-border/80 transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none shrink-0"
            aria-label="Close habit details"
          >
            <X className="h-5 w-5 opacity-80" strokeWidth={2.25} />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {tab === "insights" ? (
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide">
            <HabitInsightsPanel habit={habit} entryDate={entryDate} />
          </div>
        ) : (
          <HabitView
            mode="edit"
            layout="panel"
            habitId={habit.id}
            onArchive={handleArchive}
            onDelete={handleDelete}
            {...habitViewProps}
          />
        )}
      </div>

      <DeleteConfirmationDialog
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Habit"
        description={`Are you sure you want to delete "${habit.name ?? UNREADABLE_LABEL}"? This will also delete all completion history.`}
      />
    </div>
  );
}

export function HabitDetailPanel({
  habit,
  onClose,
  initialTab = "insights",
  entryDate,
}: HabitDetailPanelProps) {
  if (!habit) {
    return null;
  }

  return (
    <HabitDetailPanelInner
      key={habit.id}
      habit={habit}
      onClose={onClose}
      initialTab={initialTab}
      entryDate={entryDate}
    />
  );
}
