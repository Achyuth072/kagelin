"use client";

import { format, parseISO } from "date-fns";
import { cn } from "@/lib/utils";

interface PostponeTallyProps {
  count?: number | null;
  originalDoDate?: string | null;
  className?: string;
}

/**
 * Quiet, non-judgmental monospace postponement tally (`1×`, `2×`, `3×`).
 */
export function PostponeTally({
  count,
  originalDoDate,
  className,
}: PostponeTallyProps) {
  if (!count || count < 1) return null;

  let sinceText = "";
  if (originalDoDate) {
    const parsed = parseISO(originalDoDate);
    if (!Number.isNaN(parsed.getTime())) {
      sinceText = ` since ${format(parsed, "MMM d")}`;
    }
  }

  const label = `Moved ${count} ${count === 1 ? "time" : "times"}${sinceText}`;

  return (
    <span
      data-testid="postpone-tally"
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex items-center text-[11px] font-mono tabular-nums text-muted-foreground",
        className,
      )}
    >
      {count}×
    </span>
  );
}
