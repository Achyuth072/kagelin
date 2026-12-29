"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  PanelRightClose,
  PanelRightOpen,
  Trash2,
  X,
} from "lucide-react";
import { DayLedgerPanel } from "@/components/notes/DayLedgerPanel";
import { NoteView } from "@/components/notes/NoteView";
import {
  formatNoteBadge,
  type ParsedNoteDescriptor,
} from "@/components/notes/NotesList";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { notify } from "@/lib/notify";
import {
  parseFrontmatter,
  serializeFrontmatter,
  type NoteFrontmatter,
} from "@/lib/vault/frontmatter";
import { VaultContext, type VaultContextValue } from "@/lib/vault/provider";
import { createStandaloneNote } from "@/lib/vault/standalone";
import type { NoteVaultAdapter, VaultFileMeta } from "@/lib/vault/types";

const TITLE_AUTOSAVE_MS = 400;

export interface ActiveNotePaneProps {
  descriptor: ParsedNoteDescriptor;
  vault: VaultContextValue;
  adapter: NoteVaultAdapter;
  isDraft?: boolean;
  existingPaths?: readonly string[];
  focusTitle: boolean;
  autoFocusEditor?: boolean;
  onTitleFocused: () => void;
  onDraftCreated?: (path: string) => void;
  onSaved: (
    meta: VaultFileMeta,
    fm?: NoteFrontmatter,
    rawContent?: string,
  ) => void;
  onDeleted: (path: string) => void;
  onClose: () => void;
  canDelete?: boolean;
}

export function ActiveNotePane({
  descriptor,
  vault,
  adapter,
  isDraft = false,
  existingPaths,
  focusTitle,
  autoFocusEditor = false,
  onTitleFocused,
  onDraftCreated,
  onSaved,
  onDeleted,
  onClose,
  canDelete = false,
}: ActiveNotePaneProps) {
  const { trigger } = useHaptic();
  const isStandalone = descriptor.category === "notes";
  const [suppressEditorAutoFocus] = useState(focusTitle);
  const [focusBodyAfterEnter, setFocusBodyAfterEnter] = useState(false);
  const [titleDraft, setTitleDraft] = useState(isDraft ? "" : descriptor.title);
  const [noteId, setNoteId] = useState<string | undefined>(undefined);
  const [metaReady, setMetaReady] = useState(!isStandalone || isDraft);
  const [ledgerOpen, setLedgerOpen] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const didFocusTitleRef = useRef(false);
  const metaReadyRef = useRef(!isStandalone || isDraft);
  const persistedPathRef = useRef<string | null>(
    isDraft ? null : descriptor.path,
  );
  const existingPathsRef = useRef(existingPaths);
  const fmRef = useRef<NoteFrontmatter>({});
  const bodyRef = useRef("");
  const sharedVersionRef = useRef<string | undefined>(undefined);
  const editorVersionRef = useRef<string | undefined>(undefined);
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const titleDirtyRef = useRef(false);
  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const purgedRef = useRef(false);
  const localPurgeListenersRef = useRef(new Set<() => void>());
  const onSavedRef = useRef(onSaved);
  const onDraftCreatedRef = useRef(onDraftCreated);
  const onTitleFocusedRef = useRef(onTitleFocused);
  useEffect(() => {
    onSavedRef.current = onSaved;
    onDraftCreatedRef.current = onDraftCreated;
    onTitleFocusedRef.current = onTitleFocused;
    existingPathsRef.current = existingPaths;
  });

  useEffect(() => {
    if (focusTitle && metaReady && isStandalone && !didFocusTitleRef.current) {
      didFocusTitleRef.current = true;
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
      onTitleFocusedRef.current();
    }
  }, [focusTitle, metaReady, isStandalone]);

  const persistDraft = useCallback(
    async (title: string, body: string): Promise<VaultFileMeta | null> => {
      const created = await createStandaloneNote(
        adapter,
        existingPathsRef.current,
        title || "Untitled",
        body,
      );
      if (purgedRef.current) return null;
      persistedPathRef.current = created.meta.path;
      fmRef.current = created.frontmatter;
      sharedVersionRef.current = created.meta.version;
      editorVersionRef.current = created.meta.version;
      setNoteId(created.frontmatter.id);
      onSavedRef.current(created.meta, created.frontmatter, created.content);
      onDraftCreatedRef.current?.(created.meta.path);
      return created.meta;
    },
    [adapter],
  );

  const flushTitle = useCallback(() => {
    if (titleTimerRef.current !== null) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
    }
    if (
      !isStandalone ||
      !metaReadyRef.current ||
      purgedRef.current ||
      !titleDirtyRef.current
    ) {
      return;
    }
    titleDirtyRef.current = false;
    const task = saveChainRef.current.then(async () => {
      if (purgedRef.current) return;
      if (!persistedPathRef.current) {
        const title = fmRef.current.title?.trim() ?? "";
        if (!title && bodyRef.current.trim().length === 0) return;
        await persistDraft(title, bodyRef.current);
        return;
      }
      const nextFm: NoteFrontmatter = {
        ...fmRef.current,
        updated_at: new Date().toISOString(),
      };
      fmRef.current = nextFm;
      const serialized = serializeFrontmatter(nextFm, bodyRef.current);
      const meta = await adapter.writeFile(
        persistedPathRef.current,
        serialized,
        {
          expectedVersion: sharedVersionRef.current,
        },
      );
      if (purgedRef.current) return;
      sharedVersionRef.current = meta.version;
      onSavedRef.current(meta, nextFm, serialized);
    });
    saveChainRef.current = task.catch(() => undefined);
  }, [adapter, isStandalone, persistDraft]);

  useEffect(() => {
    const unsub = vault.registerPurgeListener(() => {
      purgedRef.current = true;
      titleDirtyRef.current = false;
      if (titleTimerRef.current !== null) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
    });
    return () => {
      unsub();
      flushTitle();
    };
  }, [vault, flushTitle]);

  const editorAdapter = useMemo<NoteVaultAdapter>(() => {
    if (!isStandalone) return adapter;
    return {
      ...adapter,
      async readFile(path) {
        const targetPath = persistedPathRef.current;
        if (!targetPath) {
          metaReadyRef.current = true;
          setMetaReady(true);
          return null;
        }
        const res = await adapter.readFile(targetPath ?? path);
        if (!res) {
          metaReadyRef.current = true;
          setMetaReady(true);
          return null;
        }
        const parsed = parseFrontmatter(res.content);
        const ownTitleUpdate =
          res.meta.version === sharedVersionRef.current &&
          editorVersionRef.current !== undefined;
        if (!ownTitleUpdate) {
          fmRef.current = parsed.frontmatter;
          bodyRef.current = parsed.body;
          sharedVersionRef.current = res.meta.version;
          editorVersionRef.current = res.meta.version;
          setTitleDraft(parsed.frontmatter.title ?? "");
          setNoteId(parsed.frontmatter.id);
          metaReadyRef.current = true;
          setMetaReady(true);
        }
        return {
          meta: ownTitleUpdate
            ? { ...res.meta, version: editorVersionRef.current! }
            : res.meta,
          content: parsed.body,
        };
      },
      async writeFile(path, body, opts) {
        const run = async () => {
          bodyRef.current = body;
          if (!persistedPathRef.current) {
            const title = fmRef.current.title?.trim() ?? "";
            if (!title && body.trim().length === 0) {
              return {
                path,
                kind: "note" as const,
                sizeBytes: 0,
                updatedAt: new Date().toISOString(),
                version: sharedVersionRef.current ?? "",
              };
            }
            const meta = await persistDraft(title, body);
            return (
              meta ?? {
                path,
                kind: "note" as const,
                sizeBytes: 0,
                updatedAt: new Date().toISOString(),
                version: sharedVersionRef.current ?? "",
              }
            );
          }
          const nextFm: NoteFrontmatter = {
            ...fmRef.current,
            updated_at: new Date().toISOString(),
          };
          fmRef.current = nextFm;
          const serialized = serializeFrontmatter(nextFm, body);
          const meta = await adapter.writeFile(
            persistedPathRef.current ?? path,
            serialized,
            {
              expectedVersion:
                sharedVersionRef.current ?? opts?.expectedVersion,
              ifNoneMatch: opts?.ifNoneMatch,
            },
          );
          sharedVersionRef.current = meta.version;
          editorVersionRef.current = meta.version;
          onSavedRef.current(meta, nextFm, serialized);
          return meta;
        };
        const p = saveChainRef.current.then(run, run);
        saveChainRef.current = p.catch(() => undefined);
        return p;
      },
    };
  }, [adapter, isStandalone]);

  const scopedVault = useMemo<VaultContextValue>(
    () => ({
      ...vault,
      adapter: isStandalone ? editorAdapter : vault.adapter,
      registerPurgeListener(listener) {
        localPurgeListenersRef.current.add(listener);
        const unsub = vault.registerPurgeListener(listener);
        return () => {
          localPurgeListenersRef.current.delete(listener);
          unsub();
        };
      },
    }),
    [vault, editorAdapter, isStandalone],
  );

  const handleConfirmDelete = async () => {
    if (isDeleting) return;
    trigger("thud");
    setIsDeleting(true);
    purgedRef.current = true;
    titleDirtyRef.current = false;
    if (titleTimerRef.current !== null) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
    }
    for (const listener of localPurgeListenersRef.current) {
      listener();
    }
    try {
      await saveChainRef.current;
      const targetPath = persistedPathRef.current ?? descriptor.path;
      await adapter.deleteFile(targetPath);
      notify.success("Note deleted");
      onDeleted(targetPath);
      onClose();
    } catch (err) {
      purgedRef.current = false;
      notify.error(
        err instanceof Error ? err.message : "Failed to delete note",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleTitleChange = (value: string) => {
    if (!metaReadyRef.current) return;
    setTitleDraft(value);
    const trimmed = value.trim();
    if (!persistedPathRef.current && !trimmed) {
      fmRef.current = { ...fmRef.current, title: "" };
      titleDirtyRef.current = false;
      if (titleTimerRef.current !== null) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      return;
    }
    fmRef.current = { ...fmRef.current, title: trimmed || "Untitled" };
    titleDirtyRef.current = true;
    if (titleTimerRef.current !== null) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(flushTitle, TITLE_AUTOSAVE_MS);
  };

  const badge = isStandalone
    ? formatNoteBadge("notes", noteId)
    : descriptor.badge;

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background">
        <header className="shrink-0 flex items-center justify-between gap-2 border-b border-border/70 px-4 py-2 md:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                trigger("tick");
                onClose();
              }}
              aria-label="Back to notes list"
              className="relative before:absolute before:-inset-0.5 before:content-[''] md:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden strokeWidth={2.25} />
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] sm:text-xs font-semibold uppercase tracking-wider tabular-nums text-brand-text">
                {badge}
              </p>
              {isStandalone ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  aria-label="Note title"
                  placeholder="Untitled"
                  value={titleDraft}
                  readOnly={!metaReady}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  onBlur={flushTitle}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setFocusBodyAfterEnter(true);
                      flushTitle();
                      const textarea =
                        editorContainerRef.current?.querySelector<HTMLTextAreaElement>(
                          'textarea[aria-label="Note editor"]',
                        );
                      if (textarea) {
                        textarea.focus();
                      } else {
                        e.currentTarget.blur();
                      }
                    }
                  }}
                  className="w-full border-0 border-b border-border/60 bg-transparent pb-0.5 text-lg font-semibold tracking-tight text-foreground placeholder:text-muted-foreground focus-visible:border-border-strong focus-visible:outline-none"
                />
              ) : (
                <h2 className="truncate text-lg font-semibold tracking-tight">
                  {descriptor.title}
                </h2>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {canDelete && (
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  trigger("tick");
                  setDeleteDialogOpen(true);
                }}
                aria-label="Delete note"
                className="relative before:absolute before:-inset-0.5 md:before:hidden before:content-[''] inline-flex h-10 w-10 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground hover:border-destructive/40 hover:bg-destructive-surface hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden strokeWidth={2.25} />
              </button>
            )}
            {descriptor.ledgerRange && (
              <button
                type="button"
                onClick={() => {
                  trigger("toggle");
                  setLedgerOpen((prev) => !prev);
                }}
                aria-expanded={ledgerOpen}
                aria-label={
                  ledgerOpen ? "Collapse Day Ledger" : "Show Day Ledger"
                }
                className="hidden xl:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ledgerOpen ? (
                  <PanelRightClose
                    className="h-4 w-4"
                    aria-hidden
                    strokeWidth={2.25}
                  />
                ) : (
                  <PanelRightOpen
                    className="h-4 w-4"
                    aria-hidden
                    strokeWidth={2.25}
                  />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                trigger("tick");
                onClose();
              }}
              aria-label="Close note"
              className="hidden md:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" aria-hidden strokeWidth={2.25} />
            </button>
          </div>
        </header>

        <div
          ref={editorContainerRef}
          className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 overflow-y-auto px-4 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:py-4 md:pb-4"
        >
          <VaultContext.Provider value={scopedVault}>
            <NoteView
              path={descriptor.path}
              dailyDate={descriptor.dailyDate ?? undefined}
              ledgerStartDate={descriptor.ledgerRange?.startDate}
              ledgerEndDate={descriptor.ledgerRange?.endDate}
              deleteOnEmpty={descriptor.category !== "notes"}
              showLedger={false}
              showOpenInNotes={false}
              autoFocus={
                focusBodyAfterEnter ||
                (autoFocusEditor && !suppressEditorAutoFocus)
              }
              placeholder={
                descriptor.dailyDate
                  ? "Write your daily note…"
                  : descriptor.category === "periodic"
                    ? "Write your periodic review…"
                    : "Start writing…"
              }
              onSaved={(meta, content) => {
                if (isStandalone) bodyRef.current = content;
                else onSaved(meta, undefined, content);
              }}
              onDeleted={onDeleted}
            />
          </VaultContext.Provider>
          {descriptor.ledgerRange && (
            <div data-testid="notes-ledger-inline" className="xl:hidden">
              <DayLedgerPanel
                startDate={descriptor.ledgerRange.startDate}
                endDate={descriptor.ledgerRange.endDate}
                defaultOpen={false}
              />
            </div>
          )}
        </div>
      </section>

      {descriptor.ledgerRange && ledgerOpen && (
        <aside
          aria-label="Day Ledger sidebar"
          data-testid="notes-ledger-rail"
          className="hidden xl:flex h-full min-h-0 w-80 shrink-0 flex-col overflow-y-auto border-l border-border/70 bg-background p-3"
        >
          <DayLedgerPanel
            startDate={descriptor.ledgerRange.startDate}
            endDate={descriptor.ledgerRange.endDate}
            defaultOpen
          />
        </aside>
      )}
      <DeleteConfirmationDialog
        isOpen={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete note"
        description={`Delete "${isStandalone ? titleDraft.trim() || "Untitled" : descriptor.title}"? This permanently removes the Markdown file from your vault and cannot be undone.`}
        confirmLabel="Delete"
      />
    </div>
  );
}
