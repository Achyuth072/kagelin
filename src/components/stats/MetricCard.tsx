"use client";

import { LucideIcon, Minus, TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { AnimatedNumber } from "@/components/ui/animated-number";

interface MetricCardProps {
  title: string;
  value: string | number;
  unit?: string;
  icon?: LucideIcon;
  trend?: {
    value: number;
    isPositive: boolean;
  };
  // "compact" tightens padding/scale for dense contexts (e.g. insights); "default" is the stats-page scale.
  size?: "default" | "compact";
  isolate?: boolean;
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
}

export function MetricCard({
  title,
  value,
  unit,
  icon: Icon,
  trend,
  size = "default",
  isolate,
  className,
  onClick,
  ariaLabel,
}: MetricCardProps) {
  const compact = size === "compact";

  const content = (
    <div
      className={cn(
        "flex flex-col min-w-0",
        compact ? "gap-1.5" : "gap-1.5 md:gap-2",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="type-ui uppercase text-[10px] md:text-xs text-muted-foreground font-medium tracking-wider wrap-break-word min-w-0">
          {title}
        </p>
        {Icon && (
          <div
            className={cn(
              "rounded-lg bg-secondary shrink-0",
              compact ? "p-1.5" : "p-1.5 md:p-2",
            )}
          >
            <Icon
              className={cn(
                "text-foreground/70",
                compact ? "h-4 w-4" : "h-4 w-4 md:h-5 md:w-5",
              )}
              strokeWidth={2.25}
            />
          </div>
        )}
      </div>
      <p
        className={cn(
          "font-mono font-semibold tracking-[-0.02em] tabular-nums leading-tight wrap-break-word min-w-0",
          compact
            ? "text-lg @[160px]:text-xl @[200px]:text-2xl"
            : "text-2xl md:text-4xl",
        )}
      >
        <AnimatedNumber
          value={value}
          isolate={isolate}
          className="tabular-nums"
        />
        {unit && (
          <span className="ml-1 text-xs font-sans font-medium tracking-normal text-muted-foreground">
            {unit}
          </span>
        )}
      </p>
      {trend && (
        <div
          role="img"
          aria-label={
            trend.value === 0
              ? "Unchanged compared to last period"
              : `${trend.isPositive ? "Increased" : "Decreased"} by ${Math.abs(trend.value)}% compared to last period`
          }
          className={cn(
            "text-[11px] md:text-xs font-bold flex items-center gap-1 w-fit px-2 py-0.5 rounded-md mt-0.5 border transition-colors",
            trend.value === 0
              ? "text-foreground/75 bg-secondary border-border"
              : trend.isPositive
                ? "text-brand-text bg-muted border-border"
                : "text-destructive-surface-foreground bg-destructive-surface border-destructive-surface-border",
          )}
        >
          {trend.value === 0 ? (
            <Minus
              className="h-3 w-3 shrink-0"
              aria-hidden="true"
              strokeWidth={2.25}
            />
          ) : trend.isPositive ? (
            <TrendingUp
              className="h-3 w-3 shrink-0"
              aria-hidden="true"
              strokeWidth={2.25}
            />
          ) : (
            <TrendingDown
              className="h-3 w-3 shrink-0"
              aria-hidden="true"
              strokeWidth={2.25}
            />
          )}
          <span className="font-mono tracking-tight tabular-nums">
            <AnimatedNumber
              value={Math.abs(trend.value)}
              suffix="%"
              isolate={isolate}
              className="tabular-nums"
            />
          </span>
        </div>
      )}
    </div>
  );

  if (onClick) {
    return (
      <Card
        className={cn(
          "@container h-full border-border p-0 overflow-hidden transition-colors hover:border-border-strong hover:bg-secondary/40",
          className,
        )}
      >
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel ?? `View details for ${title}`}
          className={cn(
            "flex flex-col w-full h-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset rounded-[inherit]",
            compact ? "p-4" : "p-4 md:p-6",
          )}
        >
          {content}
        </button>
      </Card>
    );
  }

  return (
    <Card
      className={cn(
        "@container h-full border-border",
        compact ? "p-4" : "p-4 md:p-6",
        className,
      )}
    >
      {content}
    </Card>
  );
}
