"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, CalendarDays } from "lucide-react";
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
}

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
  "h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-xs sm:text-[13px] font-medium tabular-nums border border-border bg-secondary/40 text-foreground transition-seijaku-fast hover:bg-accent/60 shrink-0 cursor-pointer";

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
    <div className="flex items-start gap-2.5 sm:gap-3 px-1.5 sm:px-3 py-2.5 rounded-md hover:bg-muted/40 transition-seijaku-fast">
      <IconCell className="h-7 sm:h-8 items-center pt-0">
        <Bell className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
      </IconCell>
      <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={toggleOn}
          aria-pressed={isOn}
          aria-label="Reminder"
          className={cn(
            "h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-xs sm:text-[13px] font-medium tracking-tight border transition-seijaku-fast shrink-0 cursor-pointer",
            isOn
              ? "bg-accent border-border-strong text-brand-text font-semibold"
              : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground hover:bg-accent/60",
          )}
        >
          {isOn ? "Reminder · On" : "Reminder · Off"}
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

            <div className="flex items-center gap-2 flex-wrap basis-full sm:basis-auto shrink-0">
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
                      "relative h-8 w-8 rounded-md text-xs font-semibold flex items-center justify-center border transition-seijaku-fast cursor-pointer before:absolute before:-inset-1 before:content-['']",
                      active
                        ? "bg-accent border-border-strong text-brand-text"
                        : "text-muted-foreground bg-secondary/40 border-border hover:text-foreground hover:bg-accent/60",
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

        {isGuestMode && (
          <p className="basis-full text-[11px] text-muted-foreground">
            Saved with your habit, but only delivered once you sign in.
          </p>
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
                "h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-xs sm:text-[13px] font-medium tracking-tight border transition-seijaku-fast inline-flex items-center gap-1.5 shrink-0 cursor-pointer",
                showOnCalendar
                  ? "bg-accent border-border-strong text-brand-text font-semibold"
                  : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground hover:bg-accent/60",
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" strokeWidth={2.25} />
              Show on calendar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
