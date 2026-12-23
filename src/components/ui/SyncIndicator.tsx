"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, WifiOff } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsOnline } from "@/lib/hooks/useIsOnline";
import { usePendingMutationCount } from "@/lib/hooks/usePendingMutationCount";
import { useUiStore } from "@/lib/store/uiStore";
import { useConflictCopies } from "@/lib/sync/conflict-copies";

const ONLINE_SYNCING_DELAY_MS = 1500;

// Mobile-only actionable sync status (desktop lives in AppSidebar); plain offline is covered by OfflineIndicator.
export function SyncIndicator() {
  const { isGuestMode, loading } = useAuth();

  if (loading || isGuestMode) return null;

  return <SyncIndicatorContent />;
}

function SyncIndicatorContent() {
  const isOnline = useIsOnline();
  const pendingMutationCount = usePendingMutationCount();
  const conflictCount = useConflictCopies().length;
  const setConflictReviewOpen = useUiStore((s) => s.setConflictReviewOpen);
  const { trigger } = useHaptic();
  const [showOnlineSyncing, setShowOnlineSyncing] = useState(false);

  const isOnlinePending = isOnline && pendingMutationCount > 0;

  useEffect(() => {
    if (!isOnlinePending) {
      const resetTimer = setTimeout(() => setShowOnlineSyncing(false), 0);
      return () => clearTimeout(resetTimer);
    }
    const timer = setTimeout(
      () => setShowOnlineSyncing(true),
      ONLINE_SYNCING_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [isOnlinePending]);

  if (conflictCount > 0) {
    const label = `${conflictCount} ${conflictCount === 1 ? "conflict" : "conflicts"}`;
    return (
      <button
        type="button"
        onClick={() => {
          trigger("toggle");
          setConflictReviewOpen(true);
        }}
        className="flex items-center justify-center gap-1.5 min-h-9 min-w-9 rounded-lg px-2 py-1.5 text-xs font-medium text-foreground/80 bg-muted hover:bg-muted/90 active:scale-95 transition-[color,background-color,transform] duration-150"
        aria-label={`Review ${label}`}
        title={`Review ${label}`}
      >
        <AlertTriangle
          className="h-3.5 w-3.5 shrink-0 text-foreground/70"
          strokeWidth={2.25}
          aria-hidden="true"
        />
        <span className="tabular-nums">{conflictCount}</span>
        <span className="hidden sm:inline">
          {conflictCount === 1 ? "conflict" : "conflicts"}
        </span>
      </button>
    );
  }

  if (pendingMutationCount === 0) return null;
  if (isOnline && !showOnlineSyncing) return null;

  const isOffline = !isOnline;
  const Icon = isOffline ? WifiOff : RefreshCw;
  const changePhrase =
    pendingMutationCount === 1
      ? "1 change is"
      : `${pendingMutationCount} changes are`;
  const heading = isOffline
    ? `Offline · ${pendingMutationCount} queued`
    : `Syncing · ${pendingMutationCount} queued`;
  const description = isOffline
    ? `${changePhrase} saved on this device and will sync automatically when you reconnect.`
    : `${changePhrase} syncing in the background.`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={() => trigger("toggle")}
          className="flex items-center justify-center gap-1.5 min-h-9 min-w-9 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent/40 active:scale-95 transition-[color,background-color,transform] duration-150"
          aria-label={heading}
          title={heading}
        >
          <Icon
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={2.25}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">
            {isOffline ? "Offline ·" : "Syncing ·"}
          </span>
          <span className="tabular-nums">{pendingMutationCount}</span>
          <span className="hidden sm:inline">queued</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} className="w-64 p-3">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Icon
            className="h-4 w-4 shrink-0 text-muted-foreground"
            strokeWidth={2.25}
            aria-hidden="true"
          />
          <span className="tabular-nums">{heading}</span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      </PopoverContent>
    </Popover>
  );
}
