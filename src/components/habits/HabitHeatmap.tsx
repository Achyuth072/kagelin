"use client";

import React, { useMemo, type ComponentProps } from "react";
import { ActivityCalendar } from "@/components/ui/activity-calendar";

type ActivityCalendarProps = ComponentProps<typeof ActivityCalendar>;
type Activity = ActivityCalendarProps["data"][number];
type BlockElement = Parameters<
  NonNullable<ActivityCalendarProps["renderBlock"]>
>[0];
import { useTheme } from "next-themes";
import { subMonths, format } from "date-fns";
import {
  ENTRY_VALUE_REST,
  ENTRY_VALUE_SKIPPED,
  type Habit,
} from "@/lib/types/habit";
import { dayValue } from "@/lib/utils/habit-score";

interface HabitHeatmapProps {
  entries: Array<{ date: string; value: number; notes?: string | null }>;
  color: string;
  className?: string;
  blockSize?: number;
  blockMargin?: number;
  startDate?: string;
  /** Omit for non-habit history (e.g. task series) — shades as Boolean. */
  habit?: Pick<Habit, "habit_type" | "target_type" | "target_value">;
}

function renderBlock(
  block: BlockElement,
  activity: Activity,
  color: string,
  notesByDate: Map<string, string>,
) {
  if (activity.level !== 0) return block;
  const isRest = activity.count === ENTRY_VALUE_REST;
  const note = isRest ? notesByDate.get(activity.date) : undefined;
  return React.cloneElement(
    block,
    {
      // Inset so the stroke stays inside the SVG viewBox at the edges.
      x: (block.props.x as number) + 0.5,
      y: (block.props.y as number) + 0.5,
      width: (block.props.width as number) - 1,
      height: (block.props.height as number) - 1,
      style: {
        ...block.props.style,
        fill: isRest ? "hsl(var(--secondary))" : block.props.style?.fill,
        stroke: isRest
          ? "hsl(var(--border-strong))"
          : activity.count === ENTRY_VALUE_SKIPPED
            ? color
            : "hsl(var(--border) / 0.5)",
        strokeWidth: 1,
        strokeDasharray: isRest ? "2 2" : undefined,
      },
    },
    isRest ? (
      <title>{note ? `Rest · ${note}` : "Rest"}</title>
    ) : (
      block.props.children
    ),
  );
}

export const HabitHeatmap = React.memo(function HabitHeatmap({
  entries,
  color,
  className,
  blockSize = 9,
  blockMargin = 2,
  startDate,
  habit = {},
}: HabitHeatmapProps) {
  const { resolvedTheme } = useTheme();
  const { habit_type, target_type, target_value } = habit;

  const calendarData = useMemo(() => {
    const now = new Date();
    const today = now.toISOString().split("T")[0];
    const dataMap = new Map(entries.map((e) => [e.date, e.value]));

    // The calendar spans only first→last date; pin both edges so a new habit still gets a full year.
    const paddedDays = new Set<string>();
    const ensureDay = (date: string) => {
      if (dataMap.has(date)) return;
      dataMap.set(date, 0);
      paddedDays.add(date);
    };
    if (startDate) ensureDay(startDate);
    ensureDay(today);
    ensureDay(format(subMonths(now, 12), "yyyy-MM-dd"));

    const habitConfig = { habit_type, target_type, target_value };
    return Array.from(dataMap.entries())
      .map(([date, value]) => {
        // A padded day has no entry; scoring its 0 would read as "met" for an at_most habit.
        const progress = paddedDays.has(date)
          ? 0
          : dayValue(value, habitConfig);
        return {
          date,
          count: value,
          // Any progress gets at least the lightest shade; only a met target gets the darkest.
          level: progress <= 0 ? 0 : Math.max(1, Math.floor(progress * 4)),
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [entries, startDate, habit_type, target_type, target_value]);

  const notesByDate = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      if (e.value === ENTRY_VALUE_REST && e.notes) {
        map.set(e.date, e.notes);
      }
    }
    return map;
  }, [entries]);

  const theme = useMemo(
    () => ({
      dark: ["#262626", `${color}33`, `${color}66`, `${color}99`, color],
      light: ["#ebebeb", `${color}33`, `${color}66`, `${color}99`, color],
    }),
    [color],
  );

  return (
    <div className={className} style={{ width: "fit-content" }}>
      <ActivityCalendar
        data={calendarData}
        theme={theme}
        colorScheme={(resolvedTheme as "light" | "dark") || "light"}
        blockSize={blockSize}
        blockMargin={blockMargin}
        blockRadius={2}
        fontSize={12}
        renderBlock={(block, activity) =>
          renderBlock(block, activity, color, notesByDate)
        }
        showColorLegend={false}
        showMonthLabels={false}
        showTotalCount={false}
        labels={{
          months: [
            "Jan",
            "Feb",
            "Mar",
            "Apr",
            "May",
            "Jun",
            "Jul",
            "Aug",
            "Sep",
            "Oct",
            "Nov",
            "Dec",
          ],
          weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
          totalCount: "{{count}} completions in {{year}}",
          legend: {
            less: "Less",
            more: "More",
          },
        }}
      />
    </div>
  );
});
