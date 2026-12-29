"use client";

import { X } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { NoteView } from "@/components/notes/NoteView";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { dailyNotePath } from "@/lib/vault/paths";

interface DailyNoteInspectorContentProps {
  date: string;
  onClose?: () => void;
  closeDisabled?: boolean;
  autoFocus?: boolean;
  compact?: boolean;
  testId?: string;
}

export function DailyNoteInspectorContent({
  date,
  onClose,
  closeDisabled = false,
  autoFocus = true,
  compact = false,
  testId = "daily-note-inspector",
}: DailyNoteInspectorContentProps) {
  const { trigger } = useHaptic();

  return (
    <div
      data-testid={testId}
      className="flex flex-1 h-full min-h-0 flex-col overflow-hidden bg-card"
    >
      <div
        className={
          compact
            ? "shrink-0 flex items-center justify-between gap-2 px-4 py-2 border-b border-border/60"
            : "shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-border/60"
        }
      >
        <div
          className={compact ? "min-w-0 flex items-baseline gap-2" : "min-w-0"}
        >
          <p className="font-mono text-[10px] uppercase tracking-wider font-semibold text-brand-text">
            Daily Note
          </p>
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {date}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            disabled={closeDisabled}
            onClick={() => {
              trigger("tick");
              onClose();
            }}
            aria-label="Close daily note"
            className="relative before:absolute before:-inset-1 sm:before:hidden before:content-[''] h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground bg-secondary hover:bg-secondary/80 border border-border/80 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none"
          >
            <X className="h-5 w-5 opacity-80" aria-hidden strokeWidth={2.25} />
          </button>
        )}
      </div>
      <div
        className={
          compact
            ? "flex-1 min-h-0 flex flex-col overflow-y-auto px-4 py-2"
            : "flex-1 min-h-0 flex flex-col overflow-y-auto px-4 py-3"
        }
      >
        <NoteView
          path={dailyNotePath(date)}
          dailyDate={date}
          autoFocus={autoFocus}
          ledgerPlacement={compact ? "bottom" : "top"}
          toolbarBgClassName="bg-card"
          placeholder="Write your daily note…"
        />
      </div>
    </div>
  );
}

interface DailyNoteDrawerProps {
  date: string | null;
  open: boolean;
  onClose: () => void;
}

export function DailyNoteDrawer({ date, open, onClose }: DailyNoteDrawerProps) {
  const { trigger } = useHaptic();
  useBackNavigation(open, onClose);

  return (
    <Drawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          trigger("tick");
          onClose();
        }
      }}
    >
      <DrawerContent className="p-0 overflow-hidden h-[85dvh] max-h-[min(85dvh,calc(100%-0.75rem))] flex flex-col">
        <DrawerTitle className="sr-only">Daily Note {date ?? ""}</DrawerTitle>
        <DrawerDescription className="sr-only">
          Daily reflection note and activity ledger for {date ?? ""}
        </DrawerDescription>
        {date && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
            <DailyNoteInspectorContent
              date={date}
              autoFocus={false}
              compact
              testId="daily-note-drawer"
            />
          </div>
        )}
      </DrawerContent>
    </Drawer>
  );
}
