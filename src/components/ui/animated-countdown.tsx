"use client";

import { cn } from "@/lib/utils";
import { useIsDocumentVisible } from "@/lib/hooks/useIsDocumentVisible";

export interface AnimatedCountdownProps {
  seconds: number;
  className?: string;
  willChange?: boolean;
  animated?: boolean;
  isRunning?: boolean;
  "data-testid"?: string;
}

export function AnimatedCountdown({
  seconds,
  className,
  animated: animatedProp,
  isRunning = false,
  "data-testid": testId,
}: AnimatedCountdownProps) {
  const isVisible = useIsDocumentVisible();
  const animated = animatedProp ?? isVisible;

  const safeSeconds = Number.isFinite(seconds)
    ? Math.max(0, Math.floor(seconds))
    : 0;
  const mins = String(Math.floor(safeSeconds / 60)).padStart(2, "0");
  const secs = String(safeSeconds % 60).padStart(2, "0");

  return (
    <div
      data-testid={testId}
      data-animated={animated ? "true" : "false"}
      className={cn("inline-flex items-baseline tabular-nums", className)}
    >
      <span>{mins}</span>
      <span
        aria-hidden="true"
        className={cn(
          isRunning &&
            animated &&
            "animate-[colon-pulse_2s_ease-in-out_infinite] motion-reduce:animate-none",
        )}
      >
        :
      </span>
      <span>{secs}</span>
    </div>
  );
}
