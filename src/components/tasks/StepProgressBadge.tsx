import { cn } from "@/lib/utils";
import type { SubtaskSummary } from "@/lib/types/task";

interface StepProgressBadgeProps {
  subtasks: SubtaskSummary[] | undefined;
  className?: string;
}

export function StepProgressBadge({
  subtasks,
  className,
}: StepProgressBadgeProps) {
  if (!subtasks || subtasks.length === 0) return null;

  const total = subtasks.length;
  const completed = subtasks.filter((s) => s.is_completed).length;
  const allCompleted = completed === total;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[11px] font-mono whitespace-nowrap",
        allCompleted
          ? "text-foreground font-semibold"
          : "text-muted-foreground",
        className,
      )}
      data-testid="step-progress-badge"
    >
      <span className="tabular-nums">
        {completed}/{total}
      </span>
      <span
        aria-hidden="true"
        className="w-7 h-1 rounded-full bg-border/70 overflow-hidden"
      >
        <span
          className={cn(
            "block h-full rounded-full transition-[width] duration-200",
            allCompleted ? "bg-brand" : "bg-foreground/60",
          )}
          style={{ width: `${(completed / total) * 100}%` }}
        />
      </span>
    </span>
  );
}
