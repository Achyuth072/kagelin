"use client";

import { useState, useEffect, useRef } from "react";
import { addDays, format } from "date-fns";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useScrollIsolation } from "@/lib/hooks/useScrollIsolation";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { Calendar } from "@/components/ui/calendar";
import { SegmentedTimePicker } from "@/components/ui/segmented-time-picker";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Clock, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

interface DateTimeWizardProps {
  title?: string;
  description?: string;
  date: Date | undefined;
  setDate: (date: Date | undefined) => void;
  onClose: () => void;
  showTime?: boolean;
  showQuickDates?: boolean;
  showFooter?: boolean;
  allowPastDates?: boolean;
  compact?: boolean;
  embedded?: boolean;
  onEveningSelect?: () => void;
  allowClear?: boolean;
  draftDate?: Date | undefined;
  onDraftChange?: (date: Date | undefined) => void;
}

function getTodayNoon() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d;
}

export function DateTimeWizard({
  title,
  description,
  date,
  setDate,
  onClose,
  showTime = true,
  showQuickDates = true,
  showFooter = true,
  allowPastDates = false,
  compact = false,
  embedded = false,
  onEveningSelect,
  allowClear = false,
  draftDate,
  onDraftChange,
}: DateTimeWizardProps) {
  const { trigger } = useHaptic();
  const [internalTempDate, setInternalTempDate] = useState<Date | undefined>(
    date,
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  const isControlledDraft = onDraftChange !== undefined;
  const tempDate = isControlledDraft ? draftDate : internalTempDate;

  const updateDraft = (next: Date | undefined) => {
    if (onDraftChange) {
      onDraftChange(next);
    } else {
      setInternalTempDate(next);
    }
  };

  useEffect(() => {
    if (!isControlledDraft) {
      setInternalTempDate(date);
    }
  }, [date, isControlledDraft]);

  useScrollIsolation(scrollRef);

  const applyTimeFromDraft = (baseDate: Date) => {
    const updatedDate = new Date(baseDate);
    if (tempDate) {
      updatedDate.setHours(tempDate.getHours(), tempDate.getMinutes(), 0, 0);
    } else {
      // Default to 12:00 PM (noon) instead of start-of-day 00:00 or 9 AM to avoid edge cases around date boundary
      updatedDate.setHours(12, 0, 0, 0);
    }
    return updatedDate;
  };

  const handleDateSelect = (newDate: Date | undefined) => {
    if (!newDate) {
      updateDraft(undefined);
      return;
    }

    const updatedDate = applyTimeFromDraft(newDate);
    updateDraft(updatedDate);

    // Date-only pickers (e.g. all-day events) have no secondary field, so 1-tap auto-closes
    if (!showTime) {
      trigger("thud");
      setDate(updatedDate);
      onClose();
      return;
    }

    // Footerless desktop popovers commit live so clicking outside or pressing Esc preserves the edit
    if (!showFooter && !embedded) {
      trigger("tick");
      setDate(updatedDate);
    }
  };

  const handleQuickPreset = (presetDate: Date, isEvening = false) => {
    trigger("thud");
    const finalDate = isEvening ? presetDate : applyTimeFromDraft(presetDate);
    updateDraft(finalDate);
    setDate(finalDate);
    if (isEvening) {
      onEveningSelect?.();
    }
    onClose();
  };

  const handleTimeChange = (newTime: Date) => {
    updateDraft(newTime);
    if (!showFooter && !embedded) {
      setDate(newTime);
    }
  };

  const onSave = () => {
    trigger("thud");
    setDate(tempDate);
    onClose();
  };

  const handleClear = () => {
    trigger("toggle");
    updateDraft(undefined);
    setDate(undefined);
    onClose();
  };

  const showClear =
    allowClear && (tempDate !== undefined || date !== undefined);

  const quickDates = [
    {
      label: "Today",
      onClick: () => {
        const today = new Date();
        today.setHours(12, 0, 0, 0);
        handleQuickPreset(today);
      },
    },
    {
      label: "Tomorrow",
      onClick: () => {
        const tomorrow = addDays(new Date(), 1);
        tomorrow.setHours(12, 0, 0, 0);
        handleQuickPreset(tomorrow);
      },
    },
    {
      label: "+1 Week",
      onClick: () => {
        const nextWeek = addDays(new Date(), 7);
        nextWeek.setHours(12, 0, 0, 0);
        handleQuickPreset(nextWeek);
      },
    },
    ...(onEveningSelect
      ? [
          {
            label: "Evening",
            onClick: () => {
              const evening = new Date();
              evening.setHours(18, 0, 0, 0);
              handleQuickPreset(evening, true);
            },
          },
        ]
      : []),
  ];

  return (
    <div
      className={cn(
        "flex flex-col w-full mx-auto overflow-hidden",
        embedded
          ? "max-w-[420px] bg-transparent"
          : "w-[320px] max-w-[calc(100vw-2rem)] bg-popover rounded-md",
      )}
    >
      {!embedded && showFooter && (title || description) && (
        <div className="flex flex-col px-3 pt-2.5 pb-2 border-b border-border gap-0.5">
          {title && (
            <div className="text-xs font-semibold text-foreground tracking-wide">
              {title}
            </div>
          )}
          {description && (
            <div className="text-[11px] text-muted-foreground leading-snug">
              {description}
            </div>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        className={cn(
          "overflow-y-auto overscroll-contain flex flex-col",
          embedded ? "p-0 gap-2" : compact ? "p-2 gap-2" : "p-2.5 gap-2.5",
        )}
        style={
          compact && !embedded
            ? {
                maxHeight: showFooter
                  ? "calc(min(440px, var(--radix-popover-content-available-height, 80dvh)) - 52px)"
                  : "min(480px, var(--radix-popover-content-available-height, 80dvh))",
              }
            : undefined
        }
      >
        {showQuickDates && (
          <div
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${quickDates.length}, minmax(0, 1fr))`,
            }}
          >
            {quickDates.map(({ label, onClick }) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                onClick={onClick}
                className={cn(
                  "relative px-1.5 rounded-md bg-secondary/50 hover:bg-accent border border-border font-medium text-foreground transition-seijaku-fast whitespace-nowrap before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0 sm:before:hidden",
                  embedded ? "h-8 text-xs" : "h-8 text-[11px]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div
          className={cn(
            "bg-card border border-border rounded-lg flex justify-center",
            embedded || compact ? "p-1.5" : "p-2",
          )}
        >
          <Calendar
            mode="single"
            selected={tempDate}
            defaultMonth={tempDate}
            onSelect={handleDateSelect}
            disabled={
              allowPastDates
                ? undefined
                : { before: new Date(new Date().setHours(0, 0, 0, 0)) }
            }
            captionLayout="label"
            startMonth={new Date(new Date().getFullYear() - 1, 0)}
            endMonth={new Date(new Date().getFullYear() + 5, 11)}
            autoFocus
            compact={embedded || compact}
            className="w-full p-0 bg-transparent [--cell-size:2.25rem]"
            classNames={{
              root: "w-full",
            }}
          />
        </div>

        {showTime && (
          <div className="flex items-center justify-between gap-2 bg-card border border-border rounded-lg px-2.5 py-1.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Clock
                className="h-3.5 w-3.5 text-brand-text"
                strokeWidth={2.25}
                aria-hidden="true"
              />
              <span>Time</span>
            </div>
            <SegmentedTimePicker
              value={tempDate ?? getTodayNoon()}
              onChange={handleTimeChange}
              onConfirm={onSave}
              compact
              size="sm"
            />
          </div>
        )}

        {embedded && showClear && (
          <button
            type="button"
            onClick={handleClear}
            className="relative w-full h-9 rounded-lg border border-border/60 text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive-surface/40 transition-seijaku-fast inline-flex items-center justify-center gap-1.5 before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2.25} />
            Clear date
          </button>
        )}
      </div>

      {!embedded && showFooter && (
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t border-border bg-background">
          {showClear ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 sm:h-8 px-2.5 text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-accent gap-1.5"
              onClick={handleClear}
            >
              <X className="w-3.5 h-3.5" strokeWidth={2.25} />
              Clear
            </Button>
          ) : (
            <div />
          )}
          <Button
            size="sm"
            className="h-11 px-5 sm:h-8 sm:px-4 w-auto gap-1.5"
            onClick={onSave}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={2.25} />
            Done
          </Button>
        </div>
      )}
    </div>
  );
}

interface DateTimeWizardSubViewProps extends DateTimeWizardProps {
  headerLabel: string;
  backAriaLabel: string;
  onBack: () => void;
  className?: string;
}

export function DateTimeWizardSubView({
  headerLabel,
  backAriaLabel,
  onBack,
  className,
  ...wizardProps
}: DateTimeWizardSubViewProps) {
  const { trigger } = useHaptic();
  const { formatTime } = useTimeFormat();
  const [draftDate, setDraftDate] = useState<Date | undefined>(
    wizardProps.date,
  );
  const onBackRef = useRef(onBack);

  useEffect(() => {
    setDraftDate(wizardProps.date);
  }, [wizardProps.date]);

  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const target = e.target as HTMLElement | null;
        if (
          typeof target?.closest === "function" &&
          target.closest(
            '[role="listbox"], [role="menu"], [data-radix-popper-content-wrapper]',
          )
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        onBackRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, []);

  const showTime = wizardProps.showTime ?? true;
  const previewText = draftDate
    ? showTime
      ? `${format(draftDate, "EEE, MMM d")} · ${formatTime(draftDate)}`
      : format(draftDate, "EEE, MMM d")
    : "No date";

  const handleDone = () => {
    trigger("thud");
    wizardProps.setDate(draftDate);
    wizardProps.onClose();
  };

  return (
    <div
      className={cn("flex flex-col bg-card text-card-foreground", className)}
    >
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3.5 py-1.5 border-b border-border/80 shrink-0">
        <button
          type="button"
          onClick={() => {
            trigger("toggle");
            onBack();
          }}
          aria-label={backAriaLabel}
          className="justify-self-start relative inline-flex items-center gap-1 h-9 px-1.5 -ml-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast before:content-[''] before:absolute before:-inset-y-1 before:inset-x-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.25} />
          <span>Back</span>
        </button>

        <div className="flex flex-col items-center text-center min-w-0">
          <span className="text-[10px] font-mono uppercase tracking-wider font-semibold text-brand-text leading-tight">
            {headerLabel}
          </span>
          <span
            data-testid="date-time-preview"
            className={cn(
              "text-xs font-medium tabular-nums truncate max-w-[180px] leading-snug",
              draftDate ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {previewText}
          </span>
        </div>

        <button
          type="button"
          onClick={handleDone}
          className="justify-self-end relative inline-flex items-center justify-center h-8 px-3.5 rounded-md bg-brand text-brand-foreground hover:bg-brand/90 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-seijaku-fast before:content-[''] before:absolute before:-inset-y-1.5 before:inset-x-0"
        >
          Done
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pt-2 pb-2.5">
        <DateTimeWizard
          {...wizardProps}
          embedded
          draftDate={draftDate}
          onDraftChange={setDraftDate}
        />
      </div>
    </div>
  );
}
