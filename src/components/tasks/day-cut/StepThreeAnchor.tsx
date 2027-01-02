"use client";

import { Button } from "@/components/ui/button";
import { ReadableText } from "@/components/encryption/ReadableText";
import type { Task } from "@/lib/types/task";
import { cn } from "@/lib/utils";

export interface StepThreeAnchorProps {
  candidates: Task[];
  selectedAnchorIds: string[];
  maxAnchors: number;
  onToggleAnchor: (taskId: string) => void;
  onConfirm: () => void;
}

export function StepThreeAnchor({
  candidates,
  selectedAnchorIds,
  maxAnchors,
  onToggleAnchor,
  onConfirm,
}: StepThreeAnchorProps) {
  return (
    <>
      <div className="p-6 flex flex-col gap-4 max-h-[65dvh] overflow-y-auto">
        <p className="text-xs text-muted-foreground">
          Select 1–3 tasks to place at the top of tomorrow&apos;s list.
        </p>

        {candidates.length === 0 ? (
          <div className="rounded-lg border border-border bg-secondary/50 px-4 py-6 text-center text-xs text-muted-foreground">
            No tasks scheduled for tomorrow yet.
          </div>
        ) : (
          <ul className="space-y-2">
            {candidates.map((task) => {
              const selectedIndex = selectedAnchorIds.indexOf(task.id);
              const isSelected = selectedIndex !== -1;
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onToggleAnchor(task.id)}
                    className={cn(
                      "w-full flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left text-xs transition-colors duration-150",
                      isSelected
                        ? "border-brand bg-secondary text-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary/50",
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "h-5 w-5 rounded-full border inline-flex items-center justify-center font-mono text-[10px] shrink-0",
                          isSelected
                            ? "border-brand bg-brand text-brand-foreground"
                            : "border-border bg-background text-muted-foreground",
                        )}
                      >
                        {isSelected ? selectedIndex + 1 : ""}
                      </span>
                      <span className="truncate font-medium">
                        <ReadableText text={task.content} />
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t border-border/80 bg-background flex items-center justify-between">
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {selectedAnchorIds.length}/{maxAnchors} selected
        </span>
        <Button type="button" onClick={onConfirm} className="text-xs">
          Close the Day
        </Button>
      </div>
    </>
  );
}
