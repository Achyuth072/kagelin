"use client";

import { useState, startTransition } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/ui/responsive-dialog";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import type { Habit } from "@/lib/types/habit";
import { HabitView } from "./HabitView";
import { HabitInsightsPanel } from "./HabitInsightsPanel";
import { SheetTabToggle, type SheetTab } from "@/components/ui/SheetTabToggle";
import { cn } from "@/lib/utils";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";
import { useHabitEditorForm } from "./useHabitEditorForm";

interface HabitSheetProps {
  open: boolean;
  onClose: () => void;
  initialHabit?: Habit | null;
  initialTab?: SheetTab;
  entryDate?: string;
}

export function HabitSheet({
  open,
  onClose,
  initialHabit,
  initialTab,
  entryDate,
}: HabitSheetProps) {
  // Prevent flicker between create/edit modes during dialog close animation.
  const [preservedHabit, setPreservedHabit] = useState<
    Habit | null | undefined
  >(initialHabit);

  if (open && initialHabit !== preservedHabit) {
    setPreservedHabit(initialHabit);
  }

  const effectiveHabit = open ? initialHabit : preservedHabit;

  // Reset tab on every open transition so reopening via "View stats" lands on Insights.
  const [tab, setTab] = useState<SheetTab>(() =>
    open && initialHabit ? (initialTab ?? "edit") : "edit",
  );
  const [prevOpenForTab, setPrevOpenForTab] = useState(open);
  if (open !== prevOpenForTab) {
    setPrevOpenForTab(open);
    if (open) {
      setTab(initialHabit ? (initialTab ?? "edit") : "edit");
    }
  }

  // Matches ResponsiveDialog breakpoint; desktop CSS grid requires explicit max-height.
  const isDrawer = useMediaQuery("(max-width: 640px)");

  const {
    habitViewProps,
    handleArchive,
    handleDelete,
    handleConfirmDelete,
    showDeleteDialog,
    setShowDeleteDialog,
  } = useHabitEditorForm({
    habit: initialHabit,
    isActive: open,
    onClose,
    closeOnSubmit: true,
  });

  const isCreationMode = !effectiveHabit;

  return (
    <ResponsiveDialog open={open} onOpenChange={onClose}>
      <ResponsiveDialogContent
        className={cn(
          "sm:top-[18dvh] sm:translate-y-0 sm:max-h-[78dvh] w-full gap-0 rounded-lg p-0 overflow-hidden outline-none sm:grid-cols-[minmax(0,1fr)] sm:max-w-lg border-border/80 shadow-none",
        )}
      >
        <div
          className={cn(
            "flex flex-col",
            isDrawer
              ? "flex-1 min-h-0 max-h-[calc(85dvh-2rem)]"
              : "max-h-[78dvh]",
          )}
        >
          <ResponsiveDialogHeader className="sr-only">
            <ResponsiveDialogTitle>
              {initialHabit ? "Edit Habit" : "New Habit"}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {initialHabit
                ? "Update your habit details and tracking frequency."
                : "Create a new habit to start tracking your daily progress."}
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>

          {!isCreationMode && (
            <div className="px-4 pt-3 pb-1 shrink-0">
              <SheetTabToggle
                value={tab}
                onValueChange={(next) => startTransition(() => setTab(next))}
                insightsLabel="History & Insights"
              />
            </div>
          )}

          <div className="flex flex-col flex-1 overflow-y-auto min-h-0 scrollbar-hide">
            {tab === "insights" && !isCreationMode ? (
              <HabitInsightsPanel
                habit={effectiveHabit!}
                entryDate={entryDate}
              />
            ) : isCreationMode ? (
              <HabitView mode="create" {...habitViewProps} />
            ) : (
              <HabitView
                mode="edit"
                habitId={effectiveHabit.id}
                onArchive={handleArchive}
                onDelete={handleDelete}
                {...habitViewProps}
              />
            )}
          </div>
        </div>
      </ResponsiveDialogContent>

      <DeleteConfirmationDialog
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Habit"
        description={`Are you sure you want to delete "${initialHabit?.name ?? UNREADABLE_LABEL}"? This will also delete all completion history.`}
      />
    </ResponsiveDialog>
  );
}
