"use client";

import { Timer } from "lucide-react";
import { IconCell } from "@/components/ui/IconCell";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { cn } from "@/lib/utils";

interface HabitFocusFieldProps {
  allowFocusTimer: boolean;
  onAllowFocusTimerChange: (value: boolean) => void;
}

const DURATION_PRESETS = [15, 30, 45, 60] as const;

export function HabitDurationPresets({
  value,
  onChange,
  includeDefault = false,
  ariaLabel,
  className,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  includeDefault?: boolean;
  ariaLabel: string;
  className?: string;
}) {
  const { trigger } = useHaptic();
  const chipClass = (active: boolean) =>
    cn(
      "h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-xs font-medium tabular-nums border transition-seijaku-fast cursor-pointer",
      active
        ? "bg-accent border-border-strong text-brand-text font-semibold"
        : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground hover:bg-accent/60",
    );

  return (
    <div
      className={cn("flex items-center gap-1 flex-wrap", className)}
      role="group"
      aria-label={ariaLabel}
    >
      {includeDefault && (
        <button
          type="button"
          onClick={() => {
            trigger("tick");
            onChange(null);
          }}
          aria-pressed={value === null}
          className={chipClass(value === null)}
        >
          Default
        </button>
      )}
      {DURATION_PRESETS.map((mins) => {
        const active = value === mins;
        return (
          <button
            key={mins}
            type="button"
            onClick={() => {
              trigger("tick");
              onChange(mins);
            }}
            aria-pressed={active}
            className={chipClass(active)}
          >
            {mins}m
          </button>
        );
      })}
    </div>
  );
}

export function HabitFocusField({
  allowFocusTimer,
  onAllowFocusTimerChange,
}: HabitFocusFieldProps) {
  const { trigger } = useHaptic();

  return (
    <div className="flex items-start gap-2.5 sm:gap-3 px-1.5 sm:px-3 py-2.5 rounded-md hover:bg-muted/40 transition-seijaku-fast">
      <IconCell className="h-7 sm:h-8 items-center pt-0">
        <Timer className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
      </IconCell>
      <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            trigger("toggle");
            onAllowFocusTimerChange(!allowFocusTimer);
          }}
          aria-pressed={allowFocusTimer}
          aria-label="Focus timer"
          className={cn(
            "h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-xs sm:text-[13px] font-medium tracking-tight border transition-seijaku-fast shrink-0 cursor-pointer",
            allowFocusTimer
              ? "bg-accent border-border-strong text-brand-text font-semibold"
              : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground hover:bg-accent/60",
          )}
        >
          {allowFocusTimer ? "Focus timer · On" : "Focus timer · Off"}
        </button>
      </div>
    </div>
  );
}

export function HabitDurationField({
  defaultDurationMinutes = null,
  onDefaultDurationMinutesChange,
}: {
  defaultDurationMinutes: number | null;
  onDefaultDurationMinutesChange: (value: number | null) => void;
}) {
  return (
    <div className="flex items-start gap-2.5 sm:gap-3 px-1.5 sm:px-3 py-2.5 rounded-md hover:bg-muted/40 transition-seijaku-fast">
      <IconCell className="h-7 sm:h-8 items-center pt-0">{null}</IconCell>
      <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
        <span className="text-xs sm:text-[13px] font-medium text-muted-foreground shrink-0">
          Duration
        </span>
        <HabitDurationPresets
          value={defaultDurationMinutes}
          onChange={onDefaultDurationMinutesChange}
          includeDefault
          ariaLabel="Habit duration"
        />
      </div>
    </div>
  );
}
