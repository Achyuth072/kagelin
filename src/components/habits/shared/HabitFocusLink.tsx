"use client";

import Link from "next/link";
import { Timer } from "lucide-react";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { primeHabitFocus } from "@/lib/hooks/useStartTaskFocus";
import type { Habit } from "@/lib/types/habit";

interface HabitFocusLinkProps {
  habit: Pick<Habit, "id" | "default_duration_minutes">;
  label: string;
  compact?: boolean;
}

export function HabitFocusLink({
  habit,
  label,
  compact = false,
}: HabitFocusLinkProps) {
  const { trigger } = useHaptic();

  return (
    <Link
      href="/focus"
      onClick={() => {
        trigger("thud");
        primeHabitFocus(habit);
      }}
      aria-label={`Start focus for ${label}`}
      className={
        compact
          ? "h-9 w-9 sm:h-6 sm:w-6 rounded-md border border-border-strong/70 bg-secondary/70 hover:bg-accent text-foreground/80 hover:text-foreground inline-flex items-center justify-center transition-colors shrink-0"
          : "inline-flex items-center gap-1 h-9 sm:h-7 px-2.5 rounded-lg border border-border-strong/70 bg-secondary/70 hover:bg-accent text-xs font-medium text-foreground/80 hover:text-foreground transition-colors shrink-0"
      }
    >
      <Timer
        className={compact ? "h-3 w-3" : "h-3.5 w-3.5"}
        strokeWidth={2.25}
      />
      {!compact && <span>Focus</span>}
    </Link>
  );
}
