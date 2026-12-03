"use client";

import { Calendar } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDueDate, isOverdue } from "@/components/tasks/task-utils";

interface DueDateChipProps {
  dueDate?: string | null;
  isCompleted?: boolean;
  prefix?: string;
  className?: string;
}

export function DueDateChip({
  dueDate,
  isCompleted = false,
  prefix,
  className,
}: DueDateChipProps) {
  if (!dueDate) return null;

  const overdue = !isCompleted && isOverdue(dueDate);
  const formatted = formatDueDate(dueDate);
  const label = prefix ? `${prefix} ${formatted}` : formatted;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px] font-medium transition-colors",
        overdue
          ? "text-warning-surface-foreground font-semibold"
          : "text-muted-foreground",
        className,
      )}
    >
      <Calendar className="h-3 w-3" strokeWidth={2.25} />
      <span>{label}</span>
    </span>
  );
}
