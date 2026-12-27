"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { get as idbGet } from "idb-keyval";
import { format, formatDistanceToNow, parseISO } from "date-fns";
import {
  ArrowRight,
  Copy,
  Download,
  HardDrive,
  Lock,
  ShieldCheck,
} from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/AuthProvider";
import { isSelfHostedMode } from "@/lib/data";
import type { EncryptionGateStatus } from "@/lib/hooks/useEncryptionGate";
import { mockStore } from "@/lib/mock/mock-store";
import type { Task } from "@/lib/types/task";
import type { Habit } from "@/lib/types/habit";
import {
  type CalendarEvent,
  toCalendarEventUI,
} from "@/lib/types/calendar-event";
import { copyTodayAsMarkdown } from "@/lib/utils/today-markdown";
import { downloadICS } from "@/lib/utils/ics-generator";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsOnline } from "@/lib/hooks/useIsOnline";
import { usePendingMutationCount } from "@/lib/hooks/usePendingMutationCount";
import { useOptionalVault } from "@/lib/vault/provider";
import { notify } from "@/lib/notify";

interface OwnershipInspectorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  encryptionStatus: EncryptionGateStatus;
}

interface WorkspaceSnapshot {
  tasks: Task[];
  habits: Habit[];
  events: CalendarEvent[];
}

function collectCachedItems<T extends { id: string }>(
  entries: [readonly unknown[], T[] | undefined][],
): T[] {
  const byId = new Map<string, T>();
  for (const [, list] of entries) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item && typeof item.id === "string" && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
  }
  return Array.from(byId.values());
}

function formatBackupDate(raw: string | null): string {
  if (!raw) return "Not backed up yet";
  const parsed = parseISO(raw);
  if (isNaN(parsed.getTime())) return "Not backed up yet";
  const relative = formatDistanceToNow(parsed, { addSuffix: true });
  return `${format(parsed, "MMM d, yyyy")} (${relative})`;
}

function formatCacheSize(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes === 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1) return "< 1 KB";
  return `${Math.round(kb).toLocaleString()} KB`;
}

function getCryptoMeta(
  isGuestMode: boolean,
  isSelfHosted: boolean,
  encryptionStatus: EncryptionGateStatus,
): { label: string; status: string; statusClass: string } {
  if (isSelfHosted && !isGuestMode) {
    return {
      label: "Self-hosted SQLite storage",
      status: "Plaintext (v1)",
      statusClass: "font-mono text-xs text-muted-foreground shrink-0",
    };
  }
  if (isGuestMode || encryptionStatus === "not-applicable") {
    return {
      label: "Local device storage",
      status: "On-device only",
      statusClass: "font-mono text-xs text-muted-foreground shrink-0",
    };
  }
  if (encryptionStatus === "unlocked") {
    return {
      label: "Encrypted content",
      status: "Key active",
      statusClass: "font-mono text-xs text-foreground shrink-0",
    };
  }
  if (encryptionStatus === "needs-unlock") {
    return {
      label: "Encrypted content",
      status: "Account locked",
      statusClass: "font-mono text-xs text-brand shrink-0",
    };
  }
  if (encryptionStatus === "needs-setup") {
    return {
      label: "Encrypted content",
      status: "Setup required",
      statusClass: "font-mono text-xs text-brand shrink-0",
    };
  }
  return {
    label: "Encrypted content",
    status: "Key attention needed",
    statusClass: "font-mono text-xs text-brand shrink-0",
  };
}

export function OwnershipInspectorDialog({
  open,
  onOpenChange,
  encryptionStatus,
}: OwnershipInspectorDialogProps) {
  const { isGuestMode } = useAuth();
  const { trigger } = useHaptic();
  const isOnline = useIsOnline();
  const pendingCount = usePendingMutationCount();
  const queryClient = useQueryClient();
  const vault = useOptionalVault();
  const [cacheBytes, setCacheBytes] = useState<number | null>(null);
  const [vaultFootprint, setVaultFootprint] = useState<{
    count: number;
    bytes: number;
  } | null>(null);
  const [lastBackupRaw, setLastBackupRaw] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>({
    tasks: [],
    habits: [],
    events: [],
  });

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    const tasks = isGuestMode
      ? mockStore.getTasks()
      : collectCachedItems(
          queryClient.getQueriesData<Task[]>({ queryKey: ["tasks"] }),
        );
    const habits = isGuestMode
      ? mockStore.getHabits()
      : collectCachedItems(
          queryClient.getQueriesData<Habit[]>({ queryKey: ["habits"] }),
        );
    const events = isGuestMode
      ? mockStore.getEvents()
      : collectCachedItems(
          queryClient.getQueriesData<CalendarEvent[]>({
            queryKey: ["calendar-events"],
          }),
        );

    setSnapshot({ tasks, habits, events });
    setLastBackupRaw(
      typeof window !== "undefined"
        ? localStorage.getItem("kanso_last_backup_date")
        : null,
    );
    setCacheBytes(null);
    setVaultFootprint(null);

    if (vault?.status === "ready" && vault.adapter) {
      vault.adapter
        .listFiles()
        .then((files) => {
          if (cancelled) return;
          setVaultFootprint({
            count: files.length,
            bytes: files.reduce((sum, file) => sum + file.sizeBytes, 0),
          });
        })
        .catch(() => {
          if (!cancelled) setVaultFootprint(null);
        });
    }

    idbGet("REACT_QUERY_OFFLINE_CACHE")
      .then((cached) => {
        if (cancelled) return;
        if (!cached) {
          setCacheBytes(0);
          return;
        }
        const serialized = JSON.stringify(cached);
        setCacheBytes(new Blob([serialized]).size);
      })
      .catch(() => {
        if (!cancelled) setCacheBytes(null);
      });

    return () => {
      cancelled = true;
    };
  }, [open, isGuestMode, queryClient, vault?.adapter, vault?.status]);

  const handleCopyToday = async () => {
    const copied = await copyTodayAsMarkdown(snapshot.tasks);
    if (copied) {
      trigger("success");
      notify.success("Copied today's tasks as Markdown");
    } else {
      trigger("thud");
      notify.error("Could not copy to clipboard");
    }
  };

  const handleExportICS = () => {
    const eventsUI = snapshot.events
      .filter((e) => !e.is_archived)
      .map((e) => toCalendarEventUI(e));
    if (eventsUI.length === 0) {
      trigger("toggle");
      notify.info("No active calendar events to export");
      return;
    }
    downloadICS(eventsUI);
    trigger("success");
    notify.success("Exported calendar events (.ics)");
  };

  const isSelfHosted = isSelfHostedMode() && !isGuestMode;
  const isLocalOnly =
    isGuestMode || (!isSelfHosted && encryptionStatus === "not-applicable");
  const cryptoMeta = getCryptoMeta(isGuestMode, isSelfHosted, encryptionStatus);
  const modeLabel = isGuestMode
    ? "Guest · Local IndexedDB only"
    : isSelfHosted
      ? "Self-Hosted · SQLite"
      : "Registered · Zero-Knowledge Cloud";
  const showSyncQueue = !isGuestMode && (!isOnline || pendingCount > 0);
  const syncQueueLabel = !isOnline
    ? pendingCount > 0
      ? `${pendingCount} queued (offline)`
      : "Offline (0 queued)"
    : `${pendingCount} syncing`;
  const vaultFootprintLabel =
    vault?.status === "unavailable"
      ? "Unavailable"
      : vaultFootprint === null
        ? "—"
        : `${vaultFootprint.count} ${vaultFootprint.count === 1 ? "file" : "files"} (${formatCacheSize(vaultFootprint.bytes)})`;

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-130 bg-card border border-border rounded-xl shadow-none p-0 overflow-hidden gap-0 flex flex-col max-h-[85dvh] sm:max-h-[90dvh]">
        <ResponsiveDialogHeader className="px-5 pt-5 pb-4 border-b border-border/80 shrink-0 text-left">
          <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-mono uppercase tracking-wider font-semibold text-brand">
            <ShieldCheck
              className="h-3.5 w-3.5"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <span>DATA OWNERSHIP · LOCAL-FIRST</span>
          </div>
          <ResponsiveDialogTitle className="mt-1 text-lg sm:text-xl font-semibold tracking-tight text-foreground">
            Data &amp; Ownership
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="sr-only">
            Data ownership, local footprint, and cryptographic boundaries
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide px-5 py-4 space-y-4 sm:space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground font-medium">
              <HardDrive className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Storage &amp; Footprint</span>
            </div>

            <div className="border border-border/80 rounded-lg bg-secondary divide-y divide-border/80 text-xs">
              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <span className="text-muted-foreground">Mode</span>
                <span className="font-mono text-foreground text-right">
                  {modeLabel}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-border/80">
                <div className="px-3.5 py-2.5 border-r border-b sm:border-b-0 border-border/80">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    Tasks
                  </div>
                  <div className="mt-0.5 font-mono tabular-nums text-sm font-medium text-foreground">
                    {snapshot.tasks.length}
                  </div>
                </div>
                <div className="px-3.5 py-2.5 border-b sm:border-b-0 sm:border-r border-border/80">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    Habits
                  </div>
                  <div className="mt-0.5 font-mono tabular-nums text-sm font-medium text-foreground">
                    {snapshot.habits.length}
                  </div>
                </div>
                <div className="px-3.5 py-2.5 border-r border-border/80">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    Events
                  </div>
                  <div className="mt-0.5 font-mono tabular-nums text-sm font-medium text-foreground">
                    {snapshot.events.length}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    IDB Cache
                  </div>
                  <div className="mt-0.5 font-mono tabular-nums text-sm font-medium text-foreground">
                    {formatCacheSize(cacheBytes)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <span className="text-muted-foreground">Local Vault</span>
                <span className="font-mono text-foreground text-right tabular-nums">
                  {vaultFootprintLabel}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                <span className="text-muted-foreground">Last Backup</span>
                <span className="font-mono text-foreground text-right">
                  {formatBackupDate(lastBackupRaw)}
                </span>
              </div>

              {showSyncQueue && (
                <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                  <span className="text-muted-foreground">Sync Queue</span>
                  <span className="font-mono text-xs text-foreground text-right">
                    {syncQueueLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground font-medium">
              <Lock className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Cryptographic Boundaries</span>
            </div>

            <div className="border border-border/80 rounded-lg bg-card divide-y divide-border/80 text-xs">
              <div className="px-3.5 py-3 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-foreground">
                    {cryptoMeta.label}
                  </span>
                  <span className={cryptoMeta.statusClass}>
                    {cryptoMeta.status}
                  </span>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {isSelfHosted
                    ? "Tasks, habits, and events are stored in plaintext in your self-hosted SQLite database (/data/kagelin.db)."
                    : isLocalOnly
                      ? "Tasks, habits, and events stay in this browser's local storage. Client-side libsodium encryption activates when you sign in for cloud persistence."
                      : "Task titles, notes, steps, habit names, event titles & descriptions"}
                </p>
              </div>

              <div className="px-3.5 py-3 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-foreground">
                    Scheduling metadata
                  </span>
                  <span className="font-mono text-xs text-muted-foreground shrink-0">
                    {isLocalOnly ? "On-device only" : "Plaintext metadata"}
                  </span>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {isSelfHosted
                    ? "Dates, priorities, completion flags (stored on your self-hosted server so reminders work reliably)"
                    : isLocalOnly
                      ? "Dates, priorities, completion flags (stored on this device)"
                      : "Dates, priorities, completion flags (kept legible on device and server so local & background reminders work reliably)"}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 px-4 sm:px-5 py-3.5 bg-background border-t border-border/80 flex items-center justify-between gap-1.5 sm:gap-2 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-3.5">
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Copy Today (.md)"
              onClick={handleCopyToday}
              className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap bg-card border-border/80 hover:bg-accent text-foreground touch-manipulation"
            >
              <Copy
                className="h-3.5 w-3.5 mr-1 sm:mr-1.5 shrink-0"
                strokeWidth={2.25}
              />
              <span>
                Copy <span className="hidden sm:inline">Today (</span>.md
                <span className="hidden sm:inline">)</span>
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportICS}
              className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap bg-card border-border/80 hover:bg-accent text-foreground touch-manipulation"
            >
              <Download
                className="h-3.5 w-3.5 mr-1 sm:mr-1.5 shrink-0"
                strokeWidth={2.25}
              />
              Export .ics
            </Button>
          </div>

          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-9 sm:h-8 min-h-[36px] sm:min-h-8 px-2 sm:px-3 text-xs font-medium whitespace-nowrap text-muted-foreground hover:text-foreground hover:bg-accent touch-manipulation shrink-0"
          >
            <Link
              href="/settings?tab=account"
              aria-label="Backup & Cloud"
              onClick={() => {
                trigger("toggle");
                onOpenChange(false);
              }}
            >
              <span>
                Backup<span className="hidden sm:inline"> &amp; Cloud</span>
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 ml-1 sm:ml-1.5 shrink-0"
                strokeWidth={2.25}
              />
            </Link>
          </Button>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
