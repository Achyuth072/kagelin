"use client";

import React, { useState } from "react";
import { format, parseISO } from "date-fns";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { ReadableText } from "@/components/encryption/ReadableText";
import {
  FirstStepForm,
  buildFirstStepInput,
} from "@/components/tasks/shared/FirstStepForm";
import { useTasks } from "@/lib/hooks/useTasks";
import {
  useCreateTask,
  useDeleteTask,
  useUpdateTask,
} from "@/lib/hooks/useTaskMutations";
import { useUiStore } from "@/lib/store/uiStore";
import type { Task } from "@/lib/types/task";

function formatOriginalDate(originalDoDate: string | null): string | null {
  if (!originalDoDate) return null;
  const parsed = parseISO(originalDoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return format(parsed, "MMM d");
}

export function ThreeStrikePrompt() {
  const prompt = useUiStore((s) => s.threeStrikePrompt);
  const closePrompt = useUiStore((s) => s.closeThreeStrikePrompt);
  const { data: tasks = [] } = useTasks({ projectId: "all" });

  const task = prompt
    ? tasks.find((candidate) => candidate.id === prompt.taskId)
    : undefined;

  if (!prompt || !task) {
    return null;
  }

  return (
    <ThreeStrikePromptContent
      key={`${prompt.taskId}-${prompt.postponeCount}`}
      task={task}
      postponeCount={prompt.postponeCount}
      originalDoDate={prompt.originalDoDate}
      onClose={closePrompt}
    />
  );
}

interface ThreeStrikePromptContentProps {
  task: Task;
  postponeCount: number;
  originalDoDate: string | null;
  onClose: () => void;
}

function ThreeStrikePromptContent({
  task,
  postponeCount,
  originalDoDate,
  onClose,
}: ThreeStrikePromptContentProps) {
  const [stepContent, setStepContent] = useState("");
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();

  const formattedSince = formatOriginalDate(originalDoDate);
  const heading = formattedSince
    ? `Moved ${postponeCount} times since ${formattedSince}. What helps most?`
    : `Moved ${postponeCount} times. What helps most?`;

  const handleBreakItDown = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = stepContent.trim();
    if (!trimmed) return;

    createTask.mutate(buildFirstStepInput(task, trimmed));
    onClose();
  };

  const handleSomeday = () => {
    updateTask.mutate({
      id: task.id,
      do_date: null,
      is_evening: false,
    });
    onClose();
  };

  const handleDrop = () => {
    deleteTask.mutate(task.id);
    onClose();
  };

  return (
    <ResponsiveDialog
      open={true}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <ResponsiveDialogContent className="sm:max-w-md border-border/80 shadow-none">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="pr-8 text-base font-semibold tracking-tight">
            {heading}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-sm text-muted-foreground">
            <ReadableText text={task.content} />
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <FirstStepForm
          value={stepContent}
          onChange={setStepContent}
          onSubmit={handleBreakItDown}
          submitLabel="Break it down"
          className="pt-1"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/80">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            className="h-9 sm:h-8"
          >
            Move anyway
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSomeday}
              className="h-9 sm:h-8"
            >
              Someday
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleDrop}
              className="h-9 sm:h-8"
            >
              Drop
            </Button>
          </div>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
