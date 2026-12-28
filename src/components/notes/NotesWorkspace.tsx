"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import {
  ArrowLeft,
  HardDrive,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { DayLedgerPanel } from "@/components/notes/DayLedgerPanel";
import { NoteView } from "@/components/notes/NoteView";
import {
  NotesList,
  formatNoteBadge,
  parseNoteDescriptor,
  type FrontmatterCache,
  type NoteCategory,
  type ParsedNoteDescriptor,
} from "@/components/notes/NotesList";
import { cn } from "@/lib/utils";
import {
  parseFrontmatter,
  serializeFrontmatter,
  type NoteFrontmatter,
} from "@/lib/vault/frontmatter";
import {
  dailyNotePath,
  normalizeVaultPath,
  notePath,
  parseDailyNoteDate,
  resolveCollisionPath,
  slugifyNoteTitle,
} from "@/lib/vault/paths";
import {
  VaultContext,
  useVault,
  type VaultContextValue,
} from "@/lib/vault/provider";
import type { NoteVaultAdapter, VaultFileMeta } from "@/lib/vault/types";

const TITLE_AUTOSAVE_MS = 400;

function safeDescriptorFromQuery(
  rawPath: string | null,
  cache: FrontmatterCache,
): ParsedNoteDescriptor | null {
  if (!rawPath) return null;
  try {
    const normalized = normalizeVaultPath(rawPath);
    return parseNoteDescriptor(normalized, cache[normalized]?.data);
  } catch {
    return null;
  }
}

interface ActiveNotePaneProps {
  descriptor: ParsedNoteDescriptor;
  vault: VaultContextValue;
  adapter: NoteVaultAdapter;
  focusTitle: boolean;
  onTitleFocused: () => void;
  onSaved: (meta: VaultFileMeta, fm?: NoteFrontmatter) => void;
  onDeleted: (path: string) => void;
  onBackMobile: () => void;
}

function ActiveNotePane({
  descriptor,
  vault,
  adapter,
  focusTitle,
  onTitleFocused,
  onSaved,
  onDeleted,
  onBackMobile,
}: ActiveNotePaneProps) {
  const isStandalone = descriptor.category === "notes";
  const [titleDraft, setTitleDraft] = useState(descriptor.title);
  const [noteId, setNoteId] = useState<string | undefined>(undefined);
  const [metaReady, setMetaReady] = useState(!isStandalone);
  const [ledgerOpen, setLedgerOpen] = useState(true);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const fmRef = useRef<NoteFrontmatter>({});
  const bodyRef = useRef("");
  const sharedVersionRef = useRef<string | undefined>(undefined);
  const editorVersionRef = useRef<string | undefined>(undefined);
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const titleDirtyRef = useRef(false);
  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const purgedRef = useRef(false);
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  });

  useEffect(() => {
    if (focusTitle && metaReady && isStandalone) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
      onTitleFocused();
    }
  }, [focusTitle, metaReady, isStandalone, onTitleFocused]);

  const flushTitle = useCallback(() => {
    if (titleTimerRef.current !== null) {
      clearTimeout(titleTimerRef.current);
      titleTimerRef.current = null;
    }
    if (!isStandalone || purgedRef.current || !titleDirtyRef.current) return;
    titleDirtyRef.current = false;
    const nextFm: NoteFrontmatter = {
      ...fmRef.current,
      updated_at: new Date().toISOString(),
    };
    fmRef.current = nextFm;
    const task = saveChainRef.current.then(async () => {
      if (purgedRef.current) return;
      const meta = await adapter.writeFile(
        descriptor.path,
        serializeFrontmatter(nextFm, bodyRef.current),
        { expectedVersion: sharedVersionRef.current },
      );
      if (purgedRef.current) return;
      sharedVersionRef.current = meta.version;
      onSavedRef.current(meta, nextFm);
    });
    saveChainRef.current = task.catch(() => undefined);
  }, [adapter, descriptor.path, isStandalone]);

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
        const res = await adapter.readFile(path);
        if (!res) {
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
          const nextFm: NoteFrontmatter = {
            ...fmRef.current,
            updated_at: new Date().toISOString(),
          };
          fmRef.current = nextFm;
          bodyRef.current = body;
          const meta = await adapter.writeFile(
            path,
            serializeFrontmatter(nextFm, body),
            {
              expectedVersion:
                sharedVersionRef.current ?? opts?.expectedVersion,
              ifNoneMatch: opts?.ifNoneMatch,
            },
          );
          sharedVersionRef.current = meta.version;
          editorVersionRef.current = meta.version;
          onSavedRef.current(meta, nextFm);
          return meta;
        };
        const p = saveChainRef.current.then(run, run);
        saveChainRef.current = p.catch(() => undefined);
        return p;
      },
    };
  }, [adapter, isStandalone]);

  const scopedVault = useMemo<VaultContextValue>(
    () => (isStandalone ? { ...vault, adapter: editorAdapter } : vault),
    [vault, editorAdapter, isStandalone],
  );

  const handleTitleChange = (value: string) => {
    setTitleDraft(value);
    fmRef.current = { ...fmRef.current, title: value.trim() || "Untitled" };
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
        <header className="shrink-0 flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Back to notes list"
              className="md:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-foreground hover:bg-secondary/80"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden strokeWidth={2.25} />
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] uppercase tracking-wider tabular-nums text-muted-foreground">
                {badge}
              </p>
              {isStandalone ? (
                <input
                  ref={titleInputRef}
                  type="text"
                  aria-label="Note title"
                  placeholder="Untitled"
                  value={titleDraft}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  onBlur={flushTitle}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      flushTitle();
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-full border-0 bg-transparent p-0 text-lg font-semibold tracking-tight text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
                />
              ) : (
                <h2 className="truncate text-lg font-semibold tracking-tight">
                  {descriptor.title}
                </h2>
              )}
            </div>
          </div>
          {descriptor.ledgerRange && (
            <button
              type="button"
              onClick={() => setLedgerOpen((prev) => !prev)}
              aria-expanded={ledgerOpen}
              aria-label={
                ledgerOpen ? "Collapse Day Ledger" : "Show Day Ledger"
              }
              className="hidden md:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        </header>

        <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
          {descriptor.ledgerRange && (
            <div className="md:hidden">
              <DayLedgerPanel
                startDate={descriptor.ledgerRange.startDate}
                endDate={descriptor.ledgerRange.endDate}
                defaultOpen={false}
              />
            </div>
          )}
          <VaultContext.Provider value={scopedVault}>
            <NoteView
              path={descriptor.path}
              dailyDate={descriptor.dailyDate ?? undefined}
              showLedger={false}
              showOpenInNotes={false}
              placeholder={
                descriptor.dailyDate
                  ? "Write your daily note…"
                  : "Start writing…"
              }
              onSaved={(meta, content) => {
                if (isStandalone) bodyRef.current = content;
                else onSaved(meta);
              }}
              onDeleted={onDeleted}
            />
          </VaultContext.Provider>
        </div>
      </section>

      {descriptor.ledgerRange && ledgerOpen && (
        <aside
          aria-label="Day Ledger sidebar"
          data-testid="notes-ledger-rail"
          className="hidden md:flex h-full min-h-0 w-80 shrink-0 flex-col overflow-y-auto border-l border-border/70 bg-background p-3"
        >
          <DayLedgerPanel
            startDate={descriptor.ledgerRange.startDate}
            endDate={descriptor.ledgerRange.endDate}
            defaultOpen
          />
        </aside>
      )}
    </div>
  );
}

export function NotesWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const vault = useVault();
  const {
    adapter,
    status,
    ownerScope,
    markDailyNoteDate,
    replaceSavedDailyNoteDates,
    registerPurgeListener,
  } = vault;

  const [files, setFiles] = useState<VaultFileMeta[]>([]);
  const [frontmatterByPath, setFrontmatterByPath] = useState<FrontmatterCache>(
    {},
  );
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [focusTitlePath, setFocusTitlePath] = useState<string | null>(null);

  const activeDescriptor = safeDescriptorFromQuery(
    searchParams.get("path"),
    frontmatterByPath,
  );
  const [category, setCategory] = useState<NoteCategory>(
    () => activeDescriptor?.category ?? "daily",
  );

  const replaceDatesRef = useRef(replaceSavedDailyNoteDates);
  useEffect(() => {
    replaceDatesRef.current = replaceSavedDailyNoteDates;
  });

  useEffect(() => {
    if (!adapter || status !== "ready") return;
    let cancelled = false;
    adapter
      .listFiles()
      .then((listed) => {
        if (cancelled) return;
        setFiles(listed);
        setListError(null);
        const dailyDates: string[] = [];
        for (const f of listed) {
          const d = parseDailyNoteDate(f.path);
          if (d) dailyDates.push(d);
        }
        replaceDatesRef.current(dailyDates);
      })
      .catch((err) => {
        if (!cancelled)
          setListError(
            err instanceof Error ? err.message : "Failed to load notes",
          );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, status, ownerScope]);

  useEffect(() => {
    return registerPurgeListener(() => {
      setFiles([]);
      setFrontmatterByPath({});
      setFocusTitlePath(null);
    });
  }, [registerPurgeListener]);

  const attemptedVersionsRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!adapter || status !== "ready") return;
    const targets = files.filter((file) => {
      if (!file.path.startsWith("Notes/")) return false;
      if (category !== "notes" && activeDescriptor?.path !== file.path)
        return false;
      return (
        frontmatterByPath[file.path]?.version !== file.version &&
        attemptedVersionsRef.current.get(file.path) !== file.version
      );
    });
    if (targets.length === 0) return;
    for (const file of targets)
      attemptedVersionsRef.current.set(file.path, file.version);
    let cancelled = false;
    Promise.all(
      targets.map(async (file) => {
        const res = await adapter.readFile(file.path).catch(() => null);
        return res
          ? {
              path: file.path,
              version: res.meta.version,
              data: parseFrontmatter(res.content).frontmatter,
            }
          : null;
      }),
    ).then((entries) => {
      if (cancelled) return;
      setFrontmatterByPath((prev) => {
        const next = { ...prev };
        for (const entry of entries) {
          if (entry)
            next[entry.path] = { version: entry.version, data: entry.data };
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [
    adapter,
    status,
    files,
    category,
    activeDescriptor?.path,
    frontmatterByPath,
  ]);

  const navigateToPath = (path: string | null) =>
    router.replace(
      path ? `/notes?path=${encodeURIComponent(path)}` : "/notes",
      { scroll: false },
    );

  const handleOpenToday = () => {
    setCategory("daily");
    navigateToPath(dailyNotePath(format(new Date(), "yyyy-MM-dd")));
  };

  const handleCreateNote = async () => {
    if (!adapter || isCreating) return;
    setIsCreating(true);
    try {
      const targetPath = resolveCollisionPath(
        notePath(slugifyNoteTitle("Untitled")),
        files.map((f) => f.path),
      );
      const now = new Date().toISOString();
      const fm: NoteFrontmatter = {
        id: crypto.randomUUID(),
        title: "Untitled",
        created_at: now,
        updated_at: now,
      };
      const meta = await adapter.writeFile(
        targetPath,
        serializeFrontmatter(fm, ""),
        { ifNoneMatch: true },
      );
      setFiles((prev) => [...prev.filter((f) => f.path !== meta.path), meta]);
      setFrontmatterByPath((prev) => ({
        ...prev,
        [meta.path]: { version: meta.version, data: fm },
      }));
      setCategory("notes");
      setFocusTitlePath(meta.path);
      navigateToPath(meta.path);
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : "Failed to create note",
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleNoteSaved = (meta: VaultFileMeta, fm?: NoteFrontmatter) => {
    setFiles((prev) => [...prev.filter((f) => f.path !== meta.path), meta]);
    if (fm) {
      setFrontmatterByPath((prev) => ({
        ...prev,
        [meta.path]: { version: meta.version, data: fm },
      }));
    }
    const d = parseDailyNoteDate(meta.path);
    if (d) markDailyNoteDate(d, true);
  };

  const handleNoteDeleted = (deletedPath: string) => {
    setFiles((prev) => prev.filter((f) => f.path !== deletedPath));
    setFrontmatterByPath((prev) => {
      const next = { ...prev };
      delete next[deletedPath];
      return next;
    });
    const d = parseDailyNoteDate(deletedPath);
    if (d) markDailyNoteDate(d, false);
  };

  if (status === "unavailable" || !adapter) {
    return (
      <div className="flex h-[var(--mobile-page-height)] md:h-dvh items-center justify-center bg-background p-6">
        <div
          role="status"
          data-testid="vault-unavailable-notice"
          className="flex max-w-md flex-col items-start gap-2 rounded-xl border border-border bg-card p-5 text-sm"
        >
          <div className="flex items-center gap-2 font-medium">
            <HardDrive
              className="h-4 w-4 text-muted-foreground"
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
      </div>
    );
  }

  return (
    <div
      data-testid="notes-workspace"
      className="flex h-[var(--mobile-page-height)] md:h-dvh overflow-hidden bg-background"
    >
      <div
        className={cn(
          "h-full min-h-0 w-full md:w-72 md:shrink-0 md:border-r md:border-border/70",
          activeDescriptor ? "hidden md:block" : "block",
        )}
      >
        {listError && (
          <div
            role="alert"
            className="m-2 rounded-lg border border-warning-surface-border bg-warning-surface px-3 py-2 text-xs text-warning-surface-foreground"
          >
            {listError}
          </div>
        )}
        <NotesList
          files={files}
          frontmatterByPath={frontmatterByPath}
          category={category}
          onCategoryChange={setCategory}
          selectedPath={activeDescriptor?.path ?? null}
          onSelectPath={navigateToPath}
          onOpenToday={handleOpenToday}
          onCreateNote={() => void handleCreateNote()}
          isCreating={isCreating}
          isLoading={isLoadingList}
        />
      </div>
      <div
        className={cn(
          "h-full min-h-0 min-w-0 flex-1",
          activeDescriptor ? "flex" : "hidden md:flex",
        )}
      >
        {activeDescriptor ? (
          <ActiveNotePane
            key={`${ownerScope ?? "none"}:${activeDescriptor.path}`}
            descriptor={activeDescriptor}
            vault={vault}
            adapter={adapter}
            focusTitle={focusTitlePath === activeDescriptor.path}
            onTitleFocused={() => setFocusTitlePath(null)}
            onSaved={handleNoteSaved}
            onDeleted={handleNoteDeleted}
            onBackMobile={() => navigateToPath(null)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-sm font-medium">Select a note or open Today</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Daily notes pair with your Day Ledger. Standalone notes stay local
              as Markdown files.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
