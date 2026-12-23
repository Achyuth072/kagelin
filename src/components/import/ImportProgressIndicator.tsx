"use client";

import { Progress } from "@/components/ui/progress";
import type { ImportProgress } from "@/lib/import/progress";
import { cn } from "@/lib/utils";

export function ImportProgressIndicator({
  progress,
  ariaLabel,
  className,
}: {
  progress?: ImportProgress | null;
  ariaLabel: string;
  className?: string;
}) {
  const hasCounts =
    progress != null &&
    progress.total !== undefined &&
    progress.total > 0 &&
    progress.done !== undefined;

  return (
    <div
      className={cn("space-y-1.5 shrink-0", className)}
      role="status"
      aria-live="polite"
    >
      <p className="text-xs tabular-nums text-muted-foreground">
        {hasCounts
          ? `${progress.phase} — ${progress.done} of ${progress.total}`
          : `${progress?.phase ?? "Preparing import"}...`}
      </p>
      {hasCounts && (
        <Progress
          value={Math.round((progress.done! / progress.total!) * 100)}
          aria-label={ariaLabel}
        />
      )}
    </div>
  );
}
