"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Task } from "@/lib/types/task";
import { cn } from "@/lib/utils";

/**
 * Builds the task creation payload for a concrete 5-minute first Step
 * attached to a postponed parent Task.
 */
export function buildFirstStepInput(
  task: Pick<Task, "id" | "project_id">,
  content: string,
) {
  return {
    content: content.trim(),
    project_id: task.project_id ?? undefined,
    parent_id: task.id,
    priority: 4 as const,
  };
}

interface FirstStepFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  submitLabel: string;
  size?: "sm" | "default";
  className?: string;
}

export function FirstStepForm({
  value,
  onChange,
  onSubmit,
  submitLabel,
  size = "default",
  className,
}: FirstStepFormProps) {
  const isSmall = size === "sm";
  return (
    <form
      onSubmit={onSubmit}
      className={cn("flex items-center gap-2", className)}
    >
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Write a concrete 5-minute first step..."
        aria-label="First step"
        className={isSmall ? "h-8 text-xs" : undefined}
        autoFocus
      />
      <Button
        type="submit"
        size={isSmall ? "sm" : undefined}
        disabled={!value.trim()}
        className={cn("shrink-0", isSmall && "h-9 sm:h-8 text-xs")}
      >
        {submitLabel}
      </Button>
    </form>
  );
}
