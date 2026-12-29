"use client";

import { useContext, useState, type FormEvent, type ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { format } from "date-fns";
import { Award } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useCreateTask } from "@/lib/hooks/useTaskMutations";
import { useCoarsePointer } from "@/lib/hooks/useCoarsePointer";
import { useHaptic } from "@/lib/hooks/useHaptic";
import type { CreateTaskInput } from "@/lib/types/task";

/**
 * Builds the CreateTaskInput for an unplanned win so it counts toward
 * Today's Done tally and /stats without entering the active list.
 */
export function buildLogWinInput(
  content: string,
  now: Date = new Date(),
): CreateTaskInput {
  return {
    content: content.trim(),
    is_completed: true,
    completed_at: now.toISOString(),
    do_date: format(now, "yyyy-MM-dd"),
  };
}

interface LogWinPopoverProps {
  trigger?: ReactNode;
  align?: "start" | "center" | "end";
}

export function LogWinPopover(props: LogWinPopoverProps) {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) {
    return <LogWinPopoverView {...props} onSubmitWin={() => {}} />;
  }
  return <LogWinPopoverConnected {...props} />;
}

function LogWinPopoverConnected(props: LogWinPopoverProps) {
  const createTask = useCreateTask();
  return (
    <LogWinPopoverView
      {...props}
      onSubmitWin={(content) => {
        createTask.mutate(buildLogWinInput(content));
      }}
    />
  );
}

interface LogWinPopoverViewProps extends LogWinPopoverProps {
  onSubmitWin: (content: string) => void;
}

function LogWinPopoverView({
  trigger,
  align = "end",
  onSubmitWin,
}: LogWinPopoverViewProps) {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState("");
  const isFinePointer = !useCoarsePointer();
  const { trigger: triggerHaptic } = useHaptic();

  const trimmed = content.trim();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    triggerHaptic("toggle");
    onSubmitWin(trimmed);
    setContent("");
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Log a Win"
            className="relative before:absolute before:-inset-1 lg:before:hidden h-9 w-9 lg:w-auto items-center justify-center gap-2 rounded-lg bg-secondary hover:bg-secondary/80 border border-border px-0 lg:px-3 text-[13px] font-medium"
          >
            <Award
              className="h-4 w-4 text-foreground/70 shrink-0"
              strokeWidth={2.25}
            />
            <span className="hidden lg:inline">Log a Win</span>
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align={align}
        tabIndex={-1}
        className="w-72 max-w-[calc(100vw-2rem)] p-3 focus:outline-none"
        onOpenAutoFocus={(e) => {
          if (!isFinePointer) {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus({
              preventScroll: true,
            });
          }
        }}
      >
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div>
            <p className="type-ui text-foreground">Log a Win</p>
            <p className="type-micro text-muted-foreground mt-0.5">
              Record something you already finished today.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="What did you finish?"
              aria-label="Win description"
              autoFocus={isFinePointer}
              className="h-9 sm:h-8 text-base sm:text-xs"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!trimmed}
              className="h-9 sm:h-8 px-3 sm:px-2.5 text-xs shrink-0"
            >
              Log
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
