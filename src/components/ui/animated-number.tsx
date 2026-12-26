"use client";

import { cn } from "@/lib/utils";
import { useIsDocumentVisible } from "@/lib/hooks/useIsDocumentVisible";

export interface AnimatedNumberProps {
  value: number | string;
  format?: Intl.NumberFormatOptions;
  trend?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
  isolate?: boolean;
  animated?: boolean;
  willChange?: boolean;
  "data-testid"?: string;
}

function parseNumericValue(raw: string | number): {
  num: number;
  prefix?: string;
  suffix?: string;
} | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? { num: raw } : null;
  }
  const match = raw
    .trim()
    .match(/^([^\d-]*)(-?\d{1,3}(?:,\d{3})+|-?\d+(?:\.\d+)?)(.*)$/);
  if (!match) return null;
  const num = parseFloat(match[2].replace(/,/g, ""));
  return Number.isFinite(num)
    ? { num, prefix: match[1] || undefined, suffix: match[3] || undefined }
    : null;
}

export function AnimatedNumber({
  value,
  format,
  prefix: prefixProp,
  suffix: suffixProp,
  className,
  animated: animatedProp,
  "data-testid": testId,
}: AnimatedNumberProps) {
  const isVisible = useIsDocumentVisible();
  const animated = animatedProp ?? isVisible;
  const parsed = parseNumericValue(value);

  if (!parsed) {
    return (
      <span data-testid={testId} className={className}>
        {typeof value === "number" ? "—" : value}
      </span>
    );
  }

  const formattedNum = new Intl.NumberFormat("en-US", format).format(
    parsed.num,
  );
  const prefix = prefixProp ?? parsed.prefix ?? "";
  const suffix = suffixProp ?? parsed.suffix ?? "";

  return (
    <span
      data-testid={testId}
      data-animated={animated ? "true" : "false"}
      className={cn("tabular-nums", className)}
    >
      {prefix}
      {formattedNum}
      {suffix}
    </span>
  );
}
