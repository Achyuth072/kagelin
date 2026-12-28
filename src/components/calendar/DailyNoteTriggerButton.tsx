"use client";

import { BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";

interface DailyNoteTriggerButtonProps {
  dateKey: string;
  hasDailyNote: boolean;
  onClick: () => void;
  className?: string;
}

export function DailyNoteTriggerButton({
  dateKey,
  hasDailyNote,
  onClick,
  className,
}: DailyNoteTriggerButtonProps) {
  return (
    <button
      type="button"
      data-calendar-item="true"
      data-testid={`daily-note-trigger-${dateKey}`}
      data-daily-note-saved={hasDailyNote ? "true" : "false"}
      aria-label={
        hasDailyNote
          ? `Open daily note for ${dateKey}`
          : `Add daily note for ${dateKey}`
      }
      title={hasDailyNote ? "Open daily note" : "Add daily note"}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "relative inline-flex h-6 w-6 md:h-7 md:w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
        className,
      )}
    >
      <BookOpen
        aria-hidden="true"
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          hasDailyNote && "text-brand-text",
        )}
        strokeWidth={2.25}
      />
      {hasDailyNote && (
        <span
          data-testid="daily-note-saved-dot"
          aria-hidden="true"
          className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-brand shrink-0"
        />
      )}
    </button>
  );
}
