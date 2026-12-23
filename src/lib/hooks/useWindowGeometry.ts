"use client";

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import {
  computeWindowGeometry,
  GUTTER_PX,
  INITIAL_WIDTH_GUESS_PX,
} from "@/lib/calendar/week-window";

function computeGeometry(
  containerWidth: number,
  gutterPx: number,
  fixedDays?: number,
) {
  if (fixedDays && fixedDays > 0) {
    return {
      visibleDays: fixedDays,
      colWidth: Math.max(0, (containerWidth - gutterPx) / fixedDays),
    };
  }
  return computeWindowGeometry(containerWidth, gutterPx);
}

export function useWindowGeometry(
  containerRef: RefObject<HTMLElement | null>,
  gutterRef: RefObject<HTMLElement | null>,
  { enabled = true, fixedDays }: { enabled?: boolean; fixedDays?: number } = {},
) {
  const [geometry, setGeometry] = useState(() =>
    computeGeometry(INITIAL_WIDTH_GUESS_PX, GUTTER_PX, fixedDays),
  );

  useLayoutEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;
    const gutterPx = gutterRef.current?.clientWidth ?? GUTTER_PX;
    setGeometry(computeGeometry(el.clientWidth, gutterPx, fixedDays));
  }, [enabled, fixedDays, containerRef, gutterRef]);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const gutterPx = gutterRef.current?.clientWidth ?? GUTTER_PX;
      setGeometry(
        computeGeometry(entry.contentRect.width, gutterPx, fixedDays),
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, fixedDays, containerRef, gutterRef]);

  return geometry;
}
