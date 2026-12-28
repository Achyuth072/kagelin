"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, HardDrive } from "lucide-react";
import { DayLedgerPanel } from "@/components/notes/DayLedgerPanel";
import {
  NoteEditor,
  type NoteEditorStatus,
  type NoteSaveState,
} from "@/components/notes/NoteEditor";
import { isSelfHostedMode } from "@/lib/data";
import { cn } from "@/lib/utils";
import { useVault } from "@/lib/vault/provider";
import { VaultUnavailableError, type VaultFileMeta } from "@/lib/vault/types";

const LINK_PREFETCH =
  isSelfHostedMode() || process.env.NEXT_PUBLIC_IS_CAPACITOR === "true"
    ? undefined
    : true;

import { parseDailyNoteDate } from "@/lib/vault/paths";

const SAVE_STATE_LABEL: Record<NoteSaveState, string> = {
  idle: "Not saved yet",
  dirty: "Unsaved",
  saving: "Saving…",
  saved: "Saved",
  conflict: "External change",
  error: "Save failed",
};

export interface NoteViewProps {
  path: string;
  dailyDate?: string;
  ledgerStartDate?: string;
  ledgerEndDate?: string;
  deleteOnEmpty?: boolean;
  showLedger?: boolean;
  ledgerDefaultOpen?: boolean;
  showOpenInNotes?: boolean;
  openInNotesHref?: string;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  editorClassName?: string;
  onSaved?: (meta: VaultFileMeta, content: string) => void;
  onDeleted?: (path: string) => void;
}

interface LoadedNote {
  path: string;
  content: string;
  version: string | undefined;
  unavailable: boolean;
  error: string | null;
}

export function NoteView({
  path,
  dailyDate,
  ledgerStartDate,
  ledgerEndDate,
  deleteOnEmpty,
  showLedger = true,
  ledgerDefaultOpen = false,
  showOpenInNotes = true,
  openInNotesHref,
  placeholder,
  autoFocus = false,
  className,
  editorClassName,
  onSaved,
  onDeleted,
}: NoteViewProps) {
  const {
    adapter,
    status,
    ownerScope,
    markDailyNoteDate,
    registerPurgeListener,
  } = useVault();

  const resolvedDailyDate = dailyDate ?? parseDailyNoteDate(path);
  const resolvedStartDate = ledgerStartDate ?? resolvedDailyDate;
  const resolvedEndDate = ledgerEndDate ?? resolvedStartDate;

  const [loaded, setLoaded] = useState<LoadedNote | null>(null);
  const [editorStatus, setEditorStatus] = useState<NoteEditorStatus>({
    saveState: "idle",
    wordCount: 0,
    errorMessage: null,
  });

  useEffect(() => {
    if (!adapter || status !== "ready") return;
    let cancelled = false;
    adapter
      .readFile(path)
      .then((result) => {
        if (cancelled) return;
        setLoaded({
          path,
          content: result?.content ?? "",
          version: result?.meta.version,
          unavailable: false,
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setLoaded({
          path,
          content: "",
          version: undefined,
          unavailable: err instanceof VaultUnavailableError,
          error: err instanceof Error ? err.message : "Failed to load note",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, status, path]);

  const currentLoaded = loaded?.path === path ? loaded : null;
  const isUnavailable =
    status === "unavailable" || !adapter || Boolean(currentLoaded?.unavailable);

  if (isUnavailable) {
    return (
      <div
        role="status"
        data-testid="vault-unavailable-notice"
        className={cn(
          "flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-sm text-foreground",
          className,
        )}
      >
        <div className="flex items-center gap-2 font-medium">
          <HardDrive
            className="h-4 w-4 shrink-0 text-muted-foreground"
            aria-hidden
            strokeWidth={2.25}
          />
          <span>Local note storage is unavailable</span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Notes are stored locally as Markdown files in this browser. Private
          browsing or older browsers (such as Safari before 18.4) may disable
          OPFS storage.
        </p>
      </div>
    );
  }

  const handleSaved = (meta: VaultFileMeta, content: string) => {
    if (resolvedDailyDate) {
      markDailyNoteDate(resolvedDailyDate, true);
    }
    onSaved?.(meta, content);
  };

  const handleDeleted = (deletedPath: string) => {
    if (resolvedDailyDate) {
      markDailyNoteDate(resolvedDailyDate, false);
    }
    onDeleted?.(deletedPath);
  };

  const notesHref =
    openInNotesHref ?? `/notes?path=${encodeURIComponent(path)}`;
  const wordLabel = `${editorStatus.wordCount} ${editorStatus.wordCount === 1 ? "word" : "words"}`;
  const saveLabel =
    editorStatus.saveState === "error" && editorStatus.errorMessage
      ? editorStatus.errorMessage
      : SAVE_STATE_LABEL[editorStatus.saveState];

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-3", className)}>
      {showLedger && resolvedStartDate && resolvedEndDate && (
        <DayLedgerPanel
          startDate={resolvedStartDate}
          endDate={resolvedEndDate}
          defaultOpen={ledgerDefaultOpen}
        />
      )}

      {!currentLoaded ? (
        <div className="flex min-h-48 flex-1 items-center justify-center rounded-lg border border-border/60 bg-card text-xs text-muted-foreground">
          Loading note…
        </div>
      ) : currentLoaded.error ? (
        <div
          role="alert"
          className="rounded-lg border border-warning-surface-border bg-warning-surface px-3 py-2 text-xs text-warning-surface-foreground"
        >
          {currentLoaded.error}
        </div>
      ) : (
        <NoteEditor
          key={`${ownerScope ?? "none"}:${path}`}
          path={path}
          initialContent={currentLoaded.content}
          initialVersion={currentLoaded.version}
          adapter={adapter}
          deleteOnEmpty={deleteOnEmpty ?? resolvedDailyDate !== null}
          placeholder={placeholder}
          autoFocus={autoFocus}
          className={editorClassName}
          onStatusChange={setEditorStatus}
          onSaved={handleSaved}
          onDeleted={handleDeleted}
          registerPurgeListener={registerPurgeListener}
        />
      )}

      <footer
        data-testid="note-footer"
        className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 font-mono text-[11px] tabular-nums text-muted-foreground"
      >
        <div className="flex items-center gap-2">
          <span>{wordLabel}</span>
          <span aria-hidden>·</span>
          <span
            className={cn(
              editorStatus.saveState === "error" && "text-destructive",
              editorStatus.saveState === "conflict" &&
                "text-warning-surface-foreground",
            )}
          >
            {saveLabel}
          </span>
        </div>

        {showOpenInNotes && (
          <Link
            href={notesHref}
            prefetch={LINK_PREFETCH}
            className="inline-flex items-center gap-1 text-foreground/80 transition-colors hover:text-foreground"
          >
            <span>Open in /notes</span>
            <ArrowUpRight className="h-3 w-3" aria-hidden strokeWidth={2.25} />
          </Link>
        )}
      </footer>
    </div>
  );
}
