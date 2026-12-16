"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  Trash2,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useIsOnline } from "@/lib/hooks/useIsOnline";
import { notify } from "@/lib/notify";
import { useUiStore } from "@/lib/store/uiStore";
import {
  conflictCopyStore,
  useConflictCopies,
  VERSIONED_ENTITY_META,
  type ConflictCopy,
} from "@/lib/sync/conflict-copies";
import {
  applyConflictCopy,
  buildConflictFieldDiffs,
  formatConflictTextForClipboard,
  resolveServerRecord,
  type ResolvedServerRecord,
} from "@/lib/sync/conflict-resolution";

type ServerLoadState = { status: "loading" } | ResolvedServerRecord;

function ConflictItemCard({
  copy,
  dialogOpen,
  isOnline,
}: {
  copy: ConflictCopy;
  dialogOpen: boolean;
  isOnline: boolean;
}) {
  const queryClient = useQueryClient();
  const [serverState, setServerState] = useState<ServerLoadState>({
    status: "loading",
  });
  const [isApplying, setIsApplying] = useState(false);
  const loadSeqRef = useRef(0);
  const latestCopyRef = useRef(copy);

  useEffect(() => {
    latestCopyRef.current = copy;
  }, [copy]);

  const loadServerRecord = useCallback(
    async (forceFetch = false) => {
      const seq = ++loadSeqRef.current;
      setServerState({ status: "loading" });
      const resolved = await resolveServerRecord(
        queryClient,
        latestCopyRef.current,
        { forceFetch },
      );
      if (seq === loadSeqRef.current) {
        setServerState(resolved);
      }
    },
    [queryClient],
  );

  useEffect(() => {
    if (!dialogOpen) return;
    const seq = ++loadSeqRef.current;
    resolveServerRecord(queryClient, latestCopyRef.current).then((resolved) => {
      if (seq === loadSeqRef.current) {
        setServerState(resolved);
      }
    });
    return () => {
      loadSeqRef.current += 1;
    };
  }, [copy.key, dialogOpen, queryClient]);

  const title =
    serverState.status === "found" ? serverState.title : copy.displayTitle;
  const serverRow = serverState.status === "found" ? serverState.record : null;
  const diffs = buildConflictFieldDiffs(copy, serverRow);

  const canApply = isOnline && serverState.status === "found" && !isApplying;

  const handleApplyMine = async () => {
    if (serverState.status !== "found" || !isOnline || isApplying) return;
    setIsApplying(true);
    try {
      const result = await applyConflictCopy(
        queryClient,
        copy,
        serverState.version,
      );
      if (result.status === "applied") {
        notify.success("Applied your changes");
      } else if (result.status === "conflict") {
        notify.warning(
          "Updated on another device again — review the latest version",
        );
        await loadServerRecord(true);
      } else if (result.status === "deleted") {
        setServerState({ status: "deleted" });
      } else if (result.status === "error") {
        notify.error(result.message);
        const refreshed = await resolveServerRecord(queryClient, copy, {
          forceFetch: true,
        });
        if (refreshed.status === "found") {
          setServerState(refreshed);
        }
      }
    } finally {
      setIsApplying(false);
    }
  };

  const handleCopyText = async () => {
    const text = formatConflictTextForClipboard(copy);
    try {
      await navigator.clipboard.writeText(text);
      notify.success("Copied to clipboard");
    } catch {
      notify.error("Failed to copy to clipboard");
    }
  };

  const handleDiscard = () => {
    void conflictCopyStore.remove(copy.entityType, copy.entityId);
  };

  return (
    <div
      data-testid={`conflict-item-${copy.key}`}
      className="rounded-lg border border-border bg-card p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              {VERSIONED_ENTITY_META[copy.entityType].label}
            </span>
            <h3 className="truncate text-sm font-medium text-foreground">
              {title}
            </h3>
          </div>
        </div>
      </div>

      {serverState.status === "loading" && (
        <p className="text-xs text-muted-foreground">
          Loading latest server version...
        </p>
      )}

      {serverState.status === "error" && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
          <span className="truncate">{serverState.message}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadServerRecord(true)}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" strokeWidth={2.25} />
            Retry
          </Button>
        </div>
      )}

      {serverState.status === "deleted" && (
        <div className="flex items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground">
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-muted-foreground"
            strokeWidth={2.25}
          />
          <span>This item was deleted on another device</span>
        </div>
      )}

      {diffs.length > 0 && serverState.status !== "loading" && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[11px] font-medium text-muted-foreground">
            <span>Current (server)</span>
            <span>Yours (rejected)</span>
          </div>
          <div className="divide-y divide-border rounded-md border border-border">
            {diffs.map((diff) => (
              <div
                key={diff.field}
                className="grid grid-cols-1 gap-2 p-2.5 text-xs sm:grid-cols-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    {diff.label}
                  </div>
                  <div className="break-words text-foreground">
                    {diff.serverValue}
                  </div>
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[11px] font-medium text-muted-foreground sm:hidden">
                    Yours (rejected)
                  </div>
                  <div className="hidden text-[11px] font-medium text-muted-foreground sm:block">
                    {diff.label}
                  </div>
                  <div className="break-words font-medium text-foreground">
                    {diff.yoursValue}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isOnline && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
          <span>Offline — reconnect to apply your version</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleCopyText()}
        >
          <Copy className="mr-1.5 h-3.5 w-3.5" strokeWidth={2.25} />
          Copy text
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={handleDiscard}
          disabled={isApplying}
        >
          <Trash2 className="mr-1.5 h-3.5 w-3.5" strokeWidth={2.25} />
          Discard
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => void handleApplyMine()}
          disabled={!canApply}
        >
          <Check className="mr-1.5 h-3.5 w-3.5" strokeWidth={2.25} />
          {isApplying ? "Applying..." : "Apply mine"}
        </Button>
      </div>
    </div>
  );
}

export function ConflictReviewDialog() {
  const open = useUiStore((state) => state.isConflictReviewOpen);
  const setOpen = useUiStore((state) => state.setConflictReviewOpen);
  const copies = useConflictCopies();
  const isOnline = useIsOnline();

  return (
    <ResponsiveDialog open={open} onOpenChange={setOpen}>
      <ResponsiveDialogContent className="sm:max-w-2xl max-h-[85dvh] flex flex-col">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Conflict Review</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Compare changes rejected during sync with the latest server version.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex-1 overflow-y-auto space-y-3 py-2">
          {copies.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No unresolved conflicts.
            </p>
          ) : (
            copies.map((copy) => (
              <ConflictItemCard
                key={copy.key}
                copy={copy}
                dialogOpen={open}
                isOnline={isOnline}
              />
            ))
          )}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
