"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, CalendarDays } from "lucide-react";
import { DEFAULT_HABIT_DURATION_MINUTES } from "@/lib/types/habit";
import { cn } from "@/lib/utils";
import { IconCell } from "@/components/ui/IconCell";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SegmentedTimePicker } from "@/components/ui/segmented-time-picker";
import { useAuth } from "@/components/AuthProvider";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useIsDrawer } from "@/components/ui/responsive-dialog";

interface HabitReminderFieldProps {
  reminderTime: string | null | undefined;
  onReminderTimeChange: (value: string | null) => void;
  reminderDays: number;
  onReminderDaysChange: (value: number) => void;
  showOnCalendar?: boolean;
  onShowOnCalendarChange?: (value: boolean) => void;
  defaultDurationMinutes?: number | null;
  onDefaultDurationMinutesChange?: (value: number | null) => void;
}

const DURATION_PRESETS = [15, 30, 45, 60] as const;

const DEFAULT_TIME = "09:00";

// Bit i is Date.getDay() (Sunday = 0).
const DAY_CHIPS: { bit: number; label: string; ariaLabel: string }[] = [
  { bit: 0, label: "S", ariaLabel: "Sunday" },
  { bit: 1, label: "M", ariaLabel: "Monday" },
  { bit: 2, label: "T", ariaLabel: "Tuesday" },
  { bit: 3, label: "W", ariaLabel: "Wednesday" },
  { bit: 4, label: "T", ariaLabel: "Thursday" },
  { bit: 5, label: "F", ariaLabel: "Friday" },
  { bit: 6, label: "S", ariaLabel: "Saturday" },
];

const timeTriggerClass =
  "h-8 px-2.5 rounded-lg text-[13px] font-medium tabular-nums border border-border/40 bg-secondary/10 text-foreground transition-seijaku-fast hover:bg-secondary/40 shrink-0";

const parseTime = (value: string) => {
  const [hours, minutes] = value.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
};

const toTimeString = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

export function HabitReminderField({
  reminderTime,
  onReminderTimeChange,
  reminderDays,
  onReminderDaysChange,
  showOnCalendar = false,
  onShowOnCalendarChange,
  defaultDurationMinutes = null,
  onDefaultDurationMinutesChange,
}: HabitReminderFieldProps) {
  const { trigger } = useHaptic();
  const { formatTime } = useTimeFormat();
  const { isGuestMode } = useAuth();
  const isDrawer = useIsDrawer();
  const [inlineOpen, setInlineOpen] = useState(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(scrollTimer.current), []);
  const isOn = !!reminderTime;

  const toggleOn = () => {
    trigger("toggle");
    setInlineOpen(false);
    onReminderTimeChange(isOn ? null : DEFAULT_TIME);
  };

  const toggleDay = (bit: number) => {
    trigger("tick");
    const mask = 1 << bit;
    onReminderDaysChange(
      reminderDays & mask ? reminderDays & ~mask : reminderDays | mask,
    );
  };

  const time = parseTime(reminderTime ?? DEFAULT_TIME);
  const picker = (
    <SegmentedTimePicker
      compact
      value={time}
      onChange={(date) => onReminderTimeChange(toTimeString(date))}
    />
  );
  const timeButton = (
    <button
      type="button"
      aria-label="Reminder time"
      {...(isDrawer && { "aria-expanded": inlineOpen })}
      onClick={() => {
        trigger("toggle");
        if (isDrawer) setInlineOpen((open) => !open);
      }}
      className={timeTriggerClass}
    >
      {formatTime(time)}
    </button>
  );

  return (
    <div className="flex items-start gap-3 px-3 py-2.5 rounded-md hover:bg-muted/40 transition-seijaku-fast">
      <IconCell className="h-8 items-center pt-0">
        <Bell className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
      </IconCell>
      <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={toggleOn}
          aria-pressed={isOn}
          className={cn(
            "h-8 px-2.5 rounded-lg text-[13px] font-medium tracking-tight border border-border/40 bg-secondary/10 transition-seijaku-fast shrink-0",
            isOn
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary/40",
          )}
        >
          {isOn ? "On" : "Off"}
        </button>

        {isOn && (
          <>
            {isDrawer ? (
              timeButton
            ) : (
              <Popover>
                <PopoverTrigger asChild>{timeButton}</PopoverTrigger>
                <PopoverContent className="w-auto p-3" align="start">
                  {picker}
                </PopoverContent>
              </Popover>
            )}

            <div className="flex items-center gap-2 shrink-0">
              {DAY_CHIPS.map(({ bit, label, ariaLabel }) => {
                const active = (reminderDays & (1 << bit)) !== 0;
                return (
                  <button
                    key={bit}
                    type="button"
                    onClick={() => toggleDay(bit)}
                    aria-pressed={active}
                    aria-label={ariaLabel}
                    className={cn(
                      "relative h-8 w-8 rounded-lg text-xs font-semibold flex items-center justify-center border border-transparent transition-seijaku-fast before:absolute before:-inset-1 before:content-['']",
                      active
                        ? "bg-brand text-brand-foreground"
                        : "text-muted-foreground bg-secondary/10 border-border/40 hover:text-foreground hover:bg-secondary/40",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {isOn && isDrawer && inlineOpen && (
          <div
            className="basis-full flex justify-start pt-1"
            onFocusCapture={(e) => {
              const focused = e.target;
              // Wait for Vaul's viewport resize before scrolling.
              clearTimeout(scrollTimer.current);
              scrollTimer.current = setTimeout(
                () => focused.scrollIntoView({ block: "nearest" }),
                350,
              );
            }}
          >
            {picker}
          </div>
        )}

        {isOn && onShowOnCalendarChange && (
          <div className="basis-full flex items-center gap-2 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => {
                trigger("toggle");
                onShowOnCalendarChange(!showOnCalendar);
              }}
              aria-pressed={showOnCalendar}
              className={cn(
                "h-8 px-2.5 rounded-lg text-[12px] font-medium tracking-tight border transition-seijaku-fast inline-flex items-center gap-1.5 shrink-0",
                showOnCalendar
                  ? "bg-accent border-border-strong text-brand-text font-semibold"
                  : "bg-secondary/10 border-border/40 text-muted-foreground hover:text-foreground hover:bg-secondary/40",
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" strokeWidth={2.25} />
              Show on calendar
            </button>

            {showOnCalendar && onDefaultDurationMinutesChange && (
              <div
                className="flex items-center gap-1 shrink-0"
                role="group"
                aria-label="Calendar block duration"
              >
                {DURATION_PRESETS.map((mins) => {
                  const active =
                    (defaultDurationMinutes ??
                      DEFAULT_HABIT_DURATION_MINUTES) === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        trigger("tick");
                        onDefaultDurationMinutesChange(mins);
                      }}
                      aria-pressed={active}
                      className={cn(
                        "h-8 px-2 rounded-lg text-xs font-medium tabular-nums border transition-seijaku-fast",
                        active
                          ? "bg-brand text-brand-foreground border-transparent"
                          : "bg-secondary/10 border-border/40 text-muted-foreground hover:text-foreground hover:bg-secondary/40",
                      )}
                    >
                      {mins}m
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {isGuestMode && (
          <p className="basis-full text-[11px] text-muted-foreground">
            Saved with your habit, but only delivered once you sign in.
          </p>
        )}
      </div>
    </div>
  );
}
