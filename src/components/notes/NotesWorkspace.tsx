"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import { ActiveNotePane } from "@/components/notes/ActiveNotePane";
import {
  NotesList,
  parseNoteDescriptor,
  type FrontmatterCache,
  type NoteCategory,
  type ParsedNoteDescriptor,
} from "@/components/notes/NotesList";
import { VaultUnavailableNotice } from "@/components/notes/VaultUnavailableNotice";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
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
import { createStandaloneNote } from "@/lib/vault/standalone";
import type { VaultFileMeta, VaultSearchHit } from "@/lib/vault/types";

const SERVER_SEARCH_DEBOUNCE_MS = 150;
const MAX_EAGER_FRONTMATTER = 40;
const FRONTMATTER_CHUNK_SIZE = 8;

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
  }, [adapter, status, ownerScope]);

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
    setCategory("daily");
    navigateToPath(dailyNotePath(format(new Date(), "yyyy-MM-dd")));
  };

  const handleOpenWeekly = () => {
    setCategory("periodic");
    navigateToPath(weeklyPeriodicNote(new Date()).path);
  };

  const handleOpenMonthly = () => {
    setCategory("periodic");
    navigateToPath(monthlyPeriodicNote(new Date()).path);
  };

  const handleSelectPath = (path: string) => {
    const desc = parseNoteDescriptor(path, frontmatterByPath[path]?.data);
    if (desc && trimmedQuery) setCategory(desc.category);
    navigateToPath(path);
  };

  const handleCreateNote = async () => {
    if (!adapter || isCreating) return;
    setIsCreating(true);
    try {
      const { meta, frontmatter, content } = await createStandaloneNote(
        adapter,
        files.map((f) => f.path),
      );
      searchIndexRef.current.update(meta, content, frontmatter.title);
      setSearchIndexVersion((v) => v + 1);
      setFiles((prev) => [...prev.filter((f) => f.path !== meta.path), meta]);
      setFrontmatterByPath((prev) => ({
        ...prev,
        [meta.path]: { version: meta.version, data: frontmatter },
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
          onSelectPath={handleSelectPath}
          onOpenToday={handleOpenToday}
          onOpenWeekly={handleOpenWeekly}
          onOpenMonthly={handleOpenMonthly}
          onCreateNote={() => void handleCreateNote()}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onSearchFocus={handleSearchFocus}
          searchResults={searchResults}
          isSearching={isSearching}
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
            canDelete={files.some((f) => f.path === activeDescriptor.path)}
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
