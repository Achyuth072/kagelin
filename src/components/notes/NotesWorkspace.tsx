"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import { AlertTriangle, X } from "lucide-react";
import { ActiveNotePane } from "@/components/notes/ActiveNotePane";
import {
  NotesList,
  parseNoteDescriptor,
  type FrontmatterCache,
  type NoteCategory,
  type ParsedNoteDescriptor,
} from "@/components/notes/NotesList";
import { VaultUnavailableNotice } from "@/components/notes/VaultUnavailableNotice";
import { Button } from "@/components/ui/button";
import { isSelfHostedMode } from "@/lib/data";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { useVaultBackupReminder } from "@/lib/hooks/useVaultBackupReminder";
import { cn } from "@/lib/utils";
import {
  parseFrontmatter,
  type NoteFrontmatter,
} from "@/lib/vault/frontmatter";
import {
  dailyNotePath,
  normalizeVaultPath,
  parseDailyNoteDate,
} from "@/lib/vault/paths";
import { monthlyPeriodicNote, weeklyPeriodicNote } from "@/lib/vault/periodic";
import { useVault } from "@/lib/vault/provider";
import {
  VaultSearchIndex,
  matchVaultMetadata,
  mergeSearchHits,
} from "@/lib/vault/search";
import type { VaultFileMeta, VaultSearchHit } from "@/lib/vault/types";

const DRAFT_NOTE_PATH = "__draft__";
const DRAFT_NOTE_DESCRIPTOR: ParsedNoteDescriptor = {
  path: DRAFT_NOTE_PATH,
  category: "notes",
  title: "",
  badge: "NOTE-NEW",
  dailyDate: null,
  ledgerRange: null,
};

const SERVER_SEARCH_DEBOUNCE_MS = 150;
const MAX_EAGER_FRONTMATTER = 40;
const FRONTMATTER_CHUNK_SIZE = 8;
const LOCAL_STORAGE_NOTICE_DISMISSED_KEY = "kanso_notes_local_notice_dismissed";
const LINK_PREFETCH =
  isSelfHostedMode() || process.env.NEXT_PUBLIC_IS_CAPACITOR === "true"
    ? undefined
    : true;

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

export function NotesWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMobile = useIsMobile();
  const { trigger } = useHaptic();
  const vault = useVault();
  const [storageNoticeDismissed, setStorageNoticeDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return (
        localStorage.getItem(LOCAL_STORAGE_NOTICE_DISMISSED_KEY) === "true"
      );
    } catch {
      return false;
    }
  });
  const {
    adapter,
    status,
    ownerScope,
    markDailyNoteDate,
    replaceSavedDailyNoteDates,
    registerPurgeListener,
    vaultRevision,
  } = vault;

  const [files, setFiles] = useState<VaultFileMeta[]>([]);
  const [frontmatterByPath, setFrontmatterByPath] = useState<FrontmatterCache>(
    {},
  );
  const [isLoadingList, setIsLoadingList] = useState(true);
  useVaultBackupReminder(undefined, {
    hasFiles: !isLoadingList && files.length > 0,
  });
  const [listError, setListError] = useState<string | null>(null);
  const [draftSeq, setDraftSeq] = useState(0);
  const [promotedDraft, setPromotedDraft] = useState<{
    path: string;
    key: string;
  } | null>(null);
  const [focusTitlePath, setFocusTitlePath] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIndexVersion, setSearchIndexVersion] = useState(0);
  const [isIndexingBodies, setIsIndexingBodies] = useState(false);
  const [searchEngaged, setSearchEngaged] = useState(false);
  const [localBodyHits, setLocalBodyHits] = useState<{
    query: string;
    hits: VaultSearchHit[];
  } | null>(null);
  const [serverSearchState, setServerSearchState] = useState<{
    scope: string;
    query: string;
    hits: VaultSearchHit[];
    loading: boolean;
  } | null>(null);
  const searchIndexRef = useRef(new VaultSearchIndex());
  const hydrationAbortRef = useRef<AbortController | null>(null);
  const scopeKey = `${ownerScope ?? "none"}`;
  const trimmedQuery = searchQuery.trim();

  const isDraftNew =
    searchParams.get("new") === "1" && !searchParams.get("path");
  const activeDescriptor = isDraftNew
    ? DRAFT_NOTE_DESCRIPTOR
    : safeDescriptorFromQuery(searchParams.get("path"), frontmatterByPath);
  const [category, setCategory] = useState<NoteCategory>(
    () => activeDescriptor?.category ?? "daily",
  );

  const replaceDatesRef = useRef(replaceSavedDailyNoteDates);
  useEffect(() => {
    replaceDatesRef.current = replaceSavedDailyNoteDates;
  });

  useEffect(() => {
    if (!adapter || status !== "ready") return;
    const searchIndex = searchIndexRef.current;
    let cancelled = false;
    adapter
      .listFiles()
      .then((listed) => {
        if (cancelled) return;
        setFiles(listed);
        setListError(null);
        searchIndex.prune(listed);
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
      hydrationAbortRef.current?.abort();
      hydrationAbortRef.current = null;
      searchIndex.clear();
      attemptedVersionsRef.current.clear();
    };
  }, [adapter, status, ownerScope, vaultRevision]);

  useEffect(() => {
    return registerPurgeListener(() => {
      hydrationAbortRef.current?.abort();
      hydrationAbortRef.current = null;
      searchIndexRef.current.clear();
      attemptedVersionsRef.current.clear();
      setFiles([]);
      setFrontmatterByPath({});
      setFocusTitlePath(null);
      setSearchQuery("");
      setSearchEngaged(false);
      setLocalBodyHits(null);
      setServerSearchState(null);
      setIsIndexingBodies(false);
    });
  }, [registerPurgeListener]);

  const titlesByPath = useMemo(() => {
    const map: Record<string, string> = {};
    for (const file of files) {
      const descriptor = parseNoteDescriptor(
        file.path,
        frontmatterByPath[file.path]?.data,
      );
      if (descriptor) map[file.path] = descriptor.title;
    }
    return map;
  }, [files, frontmatterByPath]);

  const metadataHits = useMemo(
    () =>
      trimmedQuery ? matchVaultMetadata(files, trimmedQuery, titlesByPath) : [],
    [files, trimmedQuery, titlesByPath],
  );

  const handleSearchFocus = useCallback(() => {
    if (!adapter || status !== "ready" || adapter.search) return;
    setSearchEngaged(true);
  }, [adapter, status]);

  useEffect(() => {
    if (!searchEngaged || !adapter || status !== "ready" || adapter.search) {
      return;
    }
    if (files.length === 0 || hydrationAbortRef.current) return;
    const controller = new AbortController();
    hydrationAbortRef.current = controller;
    const frame = setTimeout(() => setIsIndexingBodies(true), 0);
    void searchIndexRef.current
      .hydrate(adapter, files, {
        titles: titlesByPath,
        signal: controller.signal,
        onChunk: () => {
          if (!controller.signal.aborted) setSearchIndexVersion((v) => v + 1);
        },
      })
      .finally(() => {
        clearTimeout(frame);
        if (hydrationAbortRef.current === controller) {
          hydrationAbortRef.current = null;
          setIsIndexingBodies(false);
        }
      });
  }, [searchEngaged, adapter, status, files, titlesByPath]);

  useEffect(() => {
    if (!adapter || status !== "ready" || !trimmedQuery) return;
    if (adapter.search) {
      const runSearch = adapter.search.bind(adapter);
      let cancelled = false;
      const timer = setTimeout(() => {
        setServerSearchState({
          scope: scopeKey,
          query: trimmedQuery,
          hits: [],
          loading: true,
        });
        void runSearch(trimmedQuery)
          .then((hits) => {
            if (!cancelled) {
              setServerSearchState({
                scope: scopeKey,
                query: trimmedQuery,
                hits,
                loading: false,
              });
            }
          })
          .catch(() => {
            if (!cancelled) {
              setServerSearchState({
                scope: scopeKey,
                query: trimmedQuery,
                hits: [],
                loading: false,
              });
            }
          });
      }, SERVER_SEARCH_DEBOUNCE_MS);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }

    const hits = searchIndexRef.current.searchCached(
      files,
      trimmedQuery,
      titlesByPath,
    );
    const frame = setTimeout(() => {
      setLocalBodyHits({ query: trimmedQuery, hits });
    }, 0);
    return () => clearTimeout(frame);
  }, [
    adapter,
    status,
    trimmedQuery,
    files,
    titlesByPath,
    scopeKey,
    searchIndexVersion,
  ]);

  const searchResults = useMemo(() => {
    if (!trimmedQuery) return [];
    if (adapter?.search) {
      const serverHits =
        serverSearchState?.scope === scopeKey &&
        serverSearchState?.query === trimmedQuery
          ? serverSearchState.hits
          : [];
      return mergeSearchHits(metadataHits, serverHits);
    }
    const cached =
      localBodyHits?.query === trimmedQuery ? localBodyHits.hits : [];
    return mergeSearchHits(metadataHits, cached);
  }, [
    trimmedQuery,
    adapter,
    serverSearchState,
    scopeKey,
    metadataHits,
    localBodyHits,
  ]);

  const isSearching =
    trimmedQuery.length > 0 &&
    (adapter?.search
      ? serverSearchState?.scope === scopeKey &&
        serverSearchState?.query === trimmedQuery &&
        serverSearchState.loading
      : isIndexingBodies);

  const attemptedVersionsRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (!adapter || status !== "ready") return;
    // On remote adapters (Self-Hosted REST), never eagerly GET every Notes/*.md
    // file for list metadata; only hydrate the active note if needed.
    const candidates = files.filter((file) => {
      if (!file.path.startsWith("Notes/")) return false;
      if (adapter.search) {
        if (activeDescriptor?.path !== file.path) return false;
      } else if (category !== "notes" && activeDescriptor?.path !== file.path) {
        return false;
      }
      return (
        frontmatterByPath[file.path]?.version !== file.version &&
        attemptedVersionsRef.current.get(file.path) !== file.version
      );
    });
    if (candidates.length === 0) return;

    const targets = candidates
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_EAGER_FRONTMATTER);
    for (const file of targets) {
      attemptedVersionsRef.current.set(file.path, file.version);
    }

    let cancelled = false;
    void (async () => {
      for (
        let i = 0;
        i < targets.length && !cancelled;
        i += FRONTMATTER_CHUNK_SIZE
      ) {
        const chunk = targets.slice(i, i + FRONTMATTER_CHUNK_SIZE);
        const entries = await Promise.all(
          chunk.map(async (file) => {
            const res = await adapter.readFile(file.path).catch(() => null);
            return res
              ? {
                  path: file.path,
                  version: res.meta.version,
                  data: parseFrontmatter(res.content).frontmatter,
                }
              : null;
          }),
        );
        if (cancelled) return;
        setFrontmatterByPath((prev) => {
          const next = { ...prev };
          for (const entry of entries) {
            if (entry) {
              next[entry.path] = { version: entry.version, data: entry.data };
            }
          }
          return next;
        });
      }
    })();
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

  useBackNavigation(isMobile && activeDescriptor !== null, () => {
    navigateToPath(null);
  });

  const handleOpenToday = () => {
    trigger("tick");
    setCategory("daily");
    navigateToPath(dailyNotePath(format(new Date(), "yyyy-MM-dd")));
  };

  const handleOpenWeekly = () => {
    trigger("tick");
    setCategory("periodic");
    navigateToPath(weeklyPeriodicNote(new Date()).path);
  };

  const handleOpenMonthly = () => {
    trigger("tick");
    setCategory("periodic");
    navigateToPath(monthlyPeriodicNote(new Date()).path);
  };

  const handleSelectPath = (path: string) => {
    trigger("tick");
    const desc = parseNoteDescriptor(path, frontmatterByPath[path]?.data);
    if (desc && trimmedQuery) setCategory(desc.category);
    navigateToPath(path);
  };

  const handleCreateNote = () => {
    if (!adapter) return;
    trigger("tick");
    setCategory("notes");
    setPromotedDraft(null);
    setDraftSeq((n) => n + 1);
    setFocusTitlePath(DRAFT_NOTE_PATH);
    router.replace("/notes?new=1", { scroll: false });
  };

  const draftPromotedSettledRef = useRef(false);
  useEffect(() => {
    if (!isDraftNew && promotedDraft) {
      draftPromotedSettledRef.current = true;
    } else if (isDraftNew && draftPromotedSettledRef.current) {
      draftPromotedSettledRef.current = false;
      setPromotedDraft(null);
      setDraftSeq((n) => n + 1);
    }
  }, [isDraftNew, promotedDraft]);

  const handleDraftCreated = (createdPath: string) => {
    trigger("success");
    setPromotedDraft({ path: createdPath, key: `draft-${draftSeq}` });
    navigateToPath(createdPath);
  };

  const handleNoteSaved = (
    meta: VaultFileMeta,
    fm?: NoteFrontmatter,
    rawContent?: string,
  ) => {
    setFiles((prev) => [...prev.filter((f) => f.path !== meta.path), meta]);
    if (fm) {
      setFrontmatterByPath((prev) => ({
        ...prev,
        [meta.path]: { version: meta.version, data: fm },
      }));
    }
    if (rawContent !== undefined) {
      searchIndexRef.current.update(
        meta,
        rawContent,
        fm?.title ?? titlesByPath[meta.path],
      );
      setSearchIndexVersion((v) => v + 1);
    }
    const d = parseDailyNoteDate(meta.path);
    if (d) markDailyNoteDate(d, true);
  };

  const handleNoteDeleted = (deletedPath: string) => {
    searchIndexRef.current.remove(deletedPath);
    setSearchIndexVersion((v) => v + 1);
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
        <VaultUnavailableNotice className="max-w-md p-5" />
      </div>
    );
  }

  const showLocalStorageNotice =
    status === "ready" &&
    !adapter.capabilities.userOwnedDisk &&
    !adapter.capabilities.cloudSynced &&
    !storageNoticeDismissed;

  const dismissStorageNotice = () => {
    trigger("tick");
    setStorageNoticeDismissed(true);
    try {
      localStorage.setItem(LOCAL_STORAGE_NOTICE_DISMISSED_KEY, "true");
    } catch {
      // Private browsing may reject localStorage writes.
    }
  };

  return (
    <div
      data-testid="notes-workspace"
      className="flex h-[var(--mobile-page-height)] md:h-dvh flex-col overflow-hidden bg-background"
    >
      {showLocalStorageNotice && (
        <div
          role="status"
          data-testid="notes-local-storage-notice"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-secondary px-3 py-2 text-xs text-muted-foreground"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <p className="leading-snug">
              {ownerScope === "guest"
                ? "Guest notes are stored in this browser only. Clearing browser data will erase them."
                : "Notes are stored in this browser only and do not sync to the cloud yet. Clearing browser data will erase them."}{" "}
              <Link
                href="/settings"
                prefetch={LINK_PREFETCH}
                className="relative inline-block font-medium text-foreground underline underline-offset-4 hover:text-brand-text before:absolute before:-inset-y-2 before:inset-x-0 md:before:hidden before:content-['']"
              >
                Back up in Settings
              </Link>
              .
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0 md:h-6 md:w-6"
            aria-label="Dismiss local storage notice"
            onClick={dismissStorageNotice}
          >
            <X className="h-3.5 w-3.5" aria-hidden strokeWidth={2.25} />
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "h-full min-h-0 w-full md:w-64 lg:w-72 md:shrink-0 md:border-r md:border-border/70",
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
            selectedPath={isDraftNew ? null : (activeDescriptor?.path ?? null)}
            onSelectPath={handleSelectPath}
            onOpenToday={handleOpenToday}
            onOpenWeekly={handleOpenWeekly}
            onOpenMonthly={handleOpenMonthly}
            onCreateNote={handleCreateNote}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onSearchFocus={handleSearchFocus}
            searchResults={searchResults}
            isSearching={isSearching}
            isCreating={false}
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
              key={
                isDraftNew
                  ? `${ownerScope ?? "none"}:draft-${draftSeq}`
                  : promotedDraft &&
                      activeDescriptor.path === promotedDraft.path
                    ? `${ownerScope ?? "none"}:${promotedDraft.key}`
                    : `${ownerScope ?? "none"}:${activeDescriptor.path}`
              }
              descriptor={activeDescriptor}
              vault={vault}
              adapter={adapter}
              isDraft={isDraftNew}
              existingPaths={files.map((f) => f.path)}
              focusTitle={
                isDraftNew || focusTitlePath === activeDescriptor.path
              }
              autoFocusEditor={!isMobile}
              onTitleFocused={() => setFocusTitlePath(null)}
              onDraftCreated={handleDraftCreated}
              onSaved={handleNoteSaved}
              onDeleted={handleNoteDeleted}
              onClose={() => navigateToPath(null)}
              canDelete={
                !isDraftNew &&
                files.some((f) => f.path === activeDescriptor.path)
              }
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm font-medium">Select a note or open Today</p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Daily notes pair with your Day Ledger. Standalone notes stay
                local as Markdown files.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
