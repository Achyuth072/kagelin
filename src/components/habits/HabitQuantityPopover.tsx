"use client";

import { useState, type ReactNode } from "react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  ResponsiveDialog,
  ResponsiveDialogTrigger,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/ui/responsive-dialog";
import { NumberField } from "@/components/ui/number-field";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { ENTRY_VALUE_REST, ENTRY_VALUE_SKIPPED } from "@/lib/types/habit";

interface HabitQuantityPopoverProps {
  stored: number | null;
  unit?: string | null;
  targetValue?: number | null;
  onLog: (value: number) => void;
  onClear: () => void;
  children: ReactNode;
}

export function HabitQuantityPopover({
  stored,
  unit,
  targetValue,
  onLog,
  onClear,
  children,
}: HabitQuantityPopoverProps) {
  const [open, setOpen] = useState(false);
  const isMobile = useMediaQuery("(max-width: 640px)");
  const [draft, setDraft] = useState<number | null>(null);
  const { trigger } = useHaptic();
  const hasEntry = stored !== null;
  const loggedValue =
    stored !== null &&
    stored !== ENTRY_VALUE_SKIPPED &&
    stored !== ENTRY_VALUE_REST
      ? stored
      : null;

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) setDraft(loggedValue);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (draft == null) {
      if (!hasEntry) return;
      onClear();
    } else {
      if (draft < 0) return;
      onLog(draft);
    }
    trigger("success");
    setOpen(false);
  };

  const isSubmitDisabled = draft == null && !hasEntry;

  const quickActions = (
    <div
      className={
        isMobile
          ? "flex flex-wrap items-center gap-2 pt-1"
          : "flex items-center gap-1.5 border-t border-border/50 pt-2"
      }
    >
      {targetValue != null && (
        <button
          type="button"
          onClick={() => {
            onLog(targetValue);
            trigger("success");
            setOpen(false);
          }}
          className={
            isMobile
              ? "h-10 flex-1 min-w-[110px] px-3 rounded-lg border border-border bg-secondary/40 text-[13px] font-medium tabular-nums text-foreground transition-seijaku-fast hover:bg-secondary active:scale-[0.98]"
              : "h-7 px-2.5 rounded-md border border-border/60 bg-secondary/30 text-[12px] font-medium tabular-nums text-foreground transition-seijaku-fast hover:bg-secondary"
          }
        >
          {targetValue}
          {unit ? ` ${unit}` : ""}
        </button>
      )}
      {hasEntry && (
        <button
          type="button"
          onClick={() => {
            onClear();
            trigger("success");
            setOpen(false);
          }}
          className={
            isMobile
              ? "h-10 px-3.5 rounded-lg border border-border/70 text-[13px] font-medium text-muted-foreground transition-seijaku-fast hover:bg-secondary hover:text-foreground active:scale-[0.98]"
              : "h-7 px-2 rounded-md text-[12px] font-medium text-muted-foreground transition-seijaku-fast hover:bg-secondary hover:text-foreground"
          }
        >
          Clear
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          onLog(ENTRY_VALUE_SKIPPED);
          trigger("success");
          setOpen(false);
        }}
        className={
          isMobile
            ? "ml-auto h-10 px-3.5 rounded-lg border border-border/70 text-[13px] font-medium text-muted-foreground transition-seijaku-fast hover:bg-secondary hover:text-foreground active:scale-[0.98]"
            : "ml-auto h-7 px-2 rounded-md text-[12px] font-medium text-muted-foreground transition-seijaku-fast hover:bg-secondary hover:text-foreground"
        }
      >
        Skip
      </button>
    </div>
  );

  if (isMobile) {
    return (
      <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
        <ResponsiveDialogTrigger asChild>{children}</ResponsiveDialogTrigger>
        <ResponsiveDialogContent className="px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))] flex flex-col gap-4">
          <ResponsiveDialogHeader className="p-0 pt-2 text-left">
            <ResponsiveDialogTitle className="text-[16px] font-semibold tracking-tight text-foreground">
              {unit ? `Log ${unit}` : "Log amount"}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-[13px] text-muted-foreground tabular-nums">
              {targetValue != null
                ? `Target: ${targetValue}${unit ? ` ${unit}` : ""}`
                : "Enter a quantity for this habit"}
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <NumberField
              value={draft}
              onValueChange={(val) => setDraft(val)}
              min={0}
              step={1}
              showSteppers
              scrub={false}
              autoFocus
              aria-label="Log amount"
              placeholder="0"
              className="w-full min-w-0 [&>div]:h-11 [&>div]:w-full [&>div]:min-w-0 [&>div>button]:h-11 [&>div>button]:w-11 [&>div>button]:shrink-0"
              inputClassName="h-11 w-full min-w-0 flex-1 text-[16px]"
            />
            <button
              type="submit"
              disabled={isSubmitDisabled}
              className="h-11 w-full rounded-lg bg-brand text-brand-foreground text-[14px] font-medium transition-seijaku-fast hover:bg-brand/90 active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none"
            >
              Log
            </button>
          </form>
          {quickActions}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    );
  }

  return (
    // Modal so an outside tap only dismisses, never activating what's underneath.
    <Popover modal open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        className="flex w-64 flex-col gap-2.5 p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <NumberField
            value={draft}
            onValueChange={(val) => setDraft(val)}
            min={0}
            step={1}
            showSteppers={false}
            autoFocus
            aria-label="Log amount"
            placeholder="0"
            className="w-24 shrink-0"
            inputClassName="w-24 text-left"
          />
          {unit && (
            <span className="text-[13px] text-muted-foreground truncate min-w-0">
              {unit}
            </span>
          )}
          <button
            type="submit"
            disabled={isSubmitDisabled}
            className="ml-auto h-8 px-3 shrink-0 rounded-lg bg-brand text-brand-foreground text-[13px] font-medium transition-seijaku-fast hover:bg-brand/90 disabled:opacity-40 disabled:pointer-events-none"
          >
            Log
          </button>
        </form>
        {quickActions}
      </PopoverContent>
    </Popover>
  );
}
