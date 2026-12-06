"use client";

import { Component } from "react";
import NumberFlow, {
  type NumberFlowProps,
  type Trend,
  type Format,
} from "@number-flow/react";
import { SEIJAKU_TIMING } from "@/lib/motion";
import { useIsDocumentVisible } from "@/lib/hooks/useIsDocumentVisible";

export interface AnimatedNumberProps {
  value: number | string;
  format?: Format;
  trend?: Trend;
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
  if (typeof raw === "number") return { num: raw };
  const match = raw.trim().match(/^([^\d-]*)(-?\d+(?:\.\d+)?)(.*)$/);
  if (!match) return null;
  const num = parseFloat(match[2]);
  return Number.isNaN(num)
    ? null
    : { num, prefix: match[1] || undefined, suffix: match[3] || undefined };
}

interface NumberFlowOpacityGuardProps extends NumberFlowProps {
  num: number;
  baseTiming: { duration: number; easing: string };
}

/**
 * Tracks the previous numeric value across commits without triggering a
 * synchronous double-render via render-time setState, so vanished integer
 * digits (e.g. 163 -> 16) fade out immediately instead of showing a leading 0.
 */
class NumberFlowOpacityGuard extends Component<NumberFlowOpacityGuardProps> {
  private prevNum: number | null = null;

  componentDidMount() {
    this.prevNum = this.props.num;
  }

  componentDidUpdate() {
    this.prevNum = this.props.num;
  }

  render() {
    const { num, baseTiming, ...flowProps } = this.props;
    const currentIntLength = Math.abs(Math.trunc(num)).toString().length;
    const prevIntLength =
      this.prevNum !== null
        ? Math.abs(Math.trunc(this.prevNum)).toString().length
        : currentIntLength;

    const opacityTiming =
      this.prevNum !== null && currentIntLength < prevIntLength
        ? { duration: 0 }
        : baseTiming;

    return <NumberFlow {...flowProps} opacityTiming={opacityTiming} />;
  }
}

export function AnimatedNumber({
  value,
  format,
  trend = 0,
  prefix: prefixProp,
  suffix: suffixProp,
  duration,
  className,
  isolate = true,
  animated: animatedProp,
  willChange = true,
  "data-testid": testId,
}: AnimatedNumberProps) {
  const isVisible = useIsDocumentVisible();
  const animated = animatedProp ?? isVisible;
  const parsed = parseNumericValue(value);

  if (!parsed) {
    return <span className={className}>{value}</span>;
  }

  const timing = duration
    ? { duration, easing: SEIJAKU_TIMING.easing }
    : SEIJAKU_TIMING;

  return (
    <NumberFlowOpacityGuard
      data-testid={testId}
      num={parsed.num}
      baseTiming={timing}
      value={parsed.num}
      prefix={prefixProp ?? parsed.prefix}
      suffix={suffixProp ?? parsed.suffix}
      format={format}
      trend={trend}
      className={className}
      transformTiming={timing}
      spinTiming={timing}
      isolate={isolate}
      animated={animated}
      willChange={willChange}
      respectMotionPreference
    />
  );
}
