"use client";

import * as React from "react";

export interface Activity {
  date: string;
  count: number;
  level: number;
}

export interface ActivityCalendarLabels {
  months?: string[];
  weekdays?: string[];
  totalCount?: string;
  legend?: {
    less?: string;
    more?: string;
  };
}

export interface ActivityCalendarProps {
  data: Activity[];
  theme: {
    light: string[];
    dark: string[];
  };
  colorScheme?: "light" | "dark";
  blockSize?: number;
  blockMargin?: number;
  blockRadius?: number;
  fontSize?: number;
  showColorLegend?: boolean;
  showMonthLabels?: boolean;
  showTotalCount?: boolean;
  labels?: ActivityCalendarLabels;
  renderBlock?: (
    block: React.ReactElement<React.SVGProps<SVGRectElement>>,
    activity: Activity,
  ) => React.ReactNode;
}

const DEFAULT_MONTHS = [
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
];

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_CALENDAR_SPAN_DAYS = 2000;

function parseYmdUtc(ymd: string): number {
  const match = YMD_RE.exec(ymd);
  if (!match) return Number.NaN;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return Number.NaN;
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d
  ) {
    return Number.NaN;
  }
  return ms;
}

function formatYmdUtc(ms: number): string {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function buildWeeks(data: Activity[]): Array<Array<Activity | null>> {
  if (data.length === 0) return [];

  const byDate = new Map<string, Activity>();
  let minMs = Infinity;
  let maxMs = -Infinity;

  for (const item of data) {
    const ms = parseYmdUtc(item.date);
    if (!Number.isFinite(ms)) continue;
    byDate.set(item.date, item);
    if (ms < minMs) minMs = ms;
    if (ms > maxMs) maxMs = ms;
  }

  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) return [];
  if ((maxMs - minMs) / DAY_MS > MAX_CALENDAR_SPAN_DAYS) {
    minMs = maxMs - MAX_CALENDAR_SPAN_DAYS * DAY_MS;
  }

  const firstDow = new Date(minMs).getUTCDay();
  const weeks: Array<Array<Activity | null>> = [];
  let currentWeek: Array<Activity | null> = Array.from(
    { length: firstDow },
    () => null,
  );

  for (let ms = minMs; ms <= maxMs; ms += DAY_MS) {
    const date = formatYmdUtc(ms);
    currentWeek.push(byDate.get(date) ?? { date, count: 0, level: 0 });
    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  }

  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push(null);
    }
    weeks.push(currentWeek);
  }

  return weeks;
}

export function ActivityCalendar({
  data,
  theme,
  colorScheme = "light",
  blockSize = 12,
  blockMargin = 4,
  blockRadius = 2,
  fontSize = 12,
  showColorLegend = true,
  showMonthLabels = true,
  labels,
  renderBlock,
}: ActivityCalendarProps) {
  const weeks = React.useMemo(() => buildWeeks(data), [data]);
  const palette = colorScheme === "dark" ? theme.dark : theme.light;
  const months = labels?.months ?? DEFAULT_MONTHS;

  const step = blockSize + blockMargin;
  const labelHeight = showMonthLabels ? fontSize + 8 : 0;
  const width = Math.max(blockSize, weeks.length * step - blockMargin);
  const height = labelHeight + 7 * step - blockMargin;

  const monthMarkers = React.useMemo(() => {
    if (!showMonthLabels) return [];
    const markers: Array<{ weekIndex: number; label: string }> = [];
    let lastMonth = -1;
    let lastWeekIndex = -3;

    weeks.forEach((week, weekIndex) => {
      const firstDay = week.find((d): d is Activity => d !== null);
      if (!firstDay) return;
      const month = Number(firstDay.date.slice(5, 7)) - 1;
      if (month !== lastMonth) {
        if (weekIndex - lastWeekIndex >= 3) {
          markers.push({ weekIndex, label: months[month] ?? "" });
          lastWeekIndex = weekIndex;
          lastMonth = month;
        }
      }
    });

    return markers;
  }, [weeks, showMonthLabels, months]);

  return (
    <div data-slot="activity-calendar">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block overflow-visible"
      >
        {showMonthLabels && (
          <g className="fill-muted-foreground">
            {monthMarkers.map((marker) => (
              <text
                key={`${marker.weekIndex}-${marker.label}`}
                x={marker.weekIndex * step}
                y={fontSize}
                fontSize={fontSize}
              >
                {marker.label}
              </text>
            ))}
          </g>
        )}
        {weeks.map((week, weekIndex) => (
          <g key={weekIndex} transform={`translate(${weekIndex * step}, 0)`}>
            {week.map((activity, dayIndex) => {
              if (!activity) return null;
              const maxLevel = Math.max(0, palette.length - 1);
              const rawLevel = Number.isFinite(activity.level)
                ? Math.floor(activity.level)
                : 0;
              const clampedLevel = Math.max(0, Math.min(maxLevel, rawLevel));
              const rect = (
                <rect
                  key={activity.date}
                  x={0}
                  y={labelHeight + dayIndex * step}
                  width={blockSize}
                  height={blockSize}
                  rx={blockRadius}
                  ry={blockRadius}
                  data-date={activity.date}
                  data-level={clampedLevel}
                  style={{ fill: palette[clampedLevel] }}
                />
              );
              return renderBlock ? renderBlock(rect, activity) : rect;
            })}
          </g>
        ))}
      </svg>

      {showColorLegend && (
        <footer
          className="mt-3 flex items-center justify-end gap-1 text-muted-foreground"
          style={{ fontSize }}
        >
          <span className="mr-1">{labels?.legend?.less ?? "Less"}</span>
          {palette.map((color, idx) => (
            <svg
              key={idx}
              width={blockSize}
              height={blockSize}
              aria-hidden="true"
            >
              <rect
                width={blockSize}
                height={blockSize}
                rx={blockRadius}
                ry={blockRadius}
                style={{ fill: color }}
              />
            </svg>
          ))}
          <span className="ml-1">{labels?.legend?.more ?? "More"}</span>
        </footer>
      )}
    </div>
  );
}
