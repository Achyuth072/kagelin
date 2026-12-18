"use client";

import { useState, useEffect } from "react";
import { Plus, LayoutGrid, Rows3, Pause } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { HabitOptionsMenu } from "@/components/habits/HabitOptionsMenu";
import * as m from "motion/react-m";
import { SEIJAKU_SPRING_FAST } from "@/lib/motion";

interface HabitsPageHeaderProps {
  viewMode: "grid" | "compact";
  onViewModeChange: (mode: "grid" | "compact") => void;
  onNewHabit: () => void;
  onRestSeason?: () => void;
}

export function HabitsPageHeader({
  viewMode,
  onViewModeChange,
  onNewHabit,
  onRestSeason,
}: HabitsPageHeaderProps) {
  const [activeView, setActiveView] = useState(viewMode);
  useEffect(() => {
    setActiveView(viewMode);
  }, [viewMode]);

  const { trigger } = useHaptic();

  return (
    <div className="flex items-center gap-2 shrink-0 max-md:justify-between">
      <Tabs
        value={activeView}
        onValueChange={(v) => {
          const next = v as "grid" | "compact";
          setActiveView(next);
          trigger("toggle");
          onViewModeChange(next);
        }}
        className="h-10"
      >
        <TabsList>
          <TabsTrigger
            value="grid"
            className="relative min-w-9 px-2.5 data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
          >
            {activeView === "grid" && (
              <m.span
                layoutId="habits-view-pill"
                transition={SEIJAKU_SPRING_FAST}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-md bg-card border border-border shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <LayoutGrid strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden md:inline">Grid</span>
            </span>
          </TabsTrigger>
          <TabsTrigger
            value="compact"
            className="relative min-w-9 px-2.5 data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
          >
            {activeView === "compact" && (
              <m.span
                layoutId="habits-view-pill"
                transition={SEIJAKU_SPRING_FAST}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-md bg-card border border-border shadow-xs"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <Rows3 strokeWidth={2.25} aria-hidden="true" />
              <span className="hidden md:inline">Compact</span>
            </span>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex items-center gap-2">
        {onRestSeason && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              trigger("toggle");
              onRestSeason();
            }}
            aria-label="Rest season"
            title="Rest season"
            className="h-9 w-9 sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-secondary hover:bg-secondary/80 border border-border px-0 sm:px-3 text-[13px] font-medium text-foreground whitespace-nowrap"
          >
            <Pause
              className="h-4 w-4 text-foreground/70 shrink-0"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Rest season</span>
          </Button>
        )}
        <Button
          onClick={onNewHabit}
          className="hidden md:flex h-9 items-center justify-center gap-2 px-4 rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 border-none shadow-sm shadow-brand/10 transition-seijaku shrink-0 text-[13px] font-semibold"
        >
          <Plus className="h-4 w-4" strokeWidth={2.25} />
          <span>New Habit</span>
        </Button>
        <HabitOptionsMenu />
      </div>
    </div>
  );
}
