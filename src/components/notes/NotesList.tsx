"use client";

import { format, parseISO } from "date-fns";
import { CalendarDays, FileText, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { cn } from "@/lib/utils";
import type { NoteFrontmatter } from "@/lib/vault/frontmatter";
import { parseDailyNoteDate } from "@/lib/vault/paths";
import { parsePeriodicNote } from "@/lib/vault/periodic";
import type { VaultFileMeta, VaultSearchHit } from "@/lib/vault/types";

export type NoteCategory = "daily" | "periodic" | "notes";
export type FrontmatterCache = Record<
  string,
  { version: string; data: NoteFrontmatter }
>;

export interface ParsedNoteDescriptor {
  path: string;
  category: NoteCategory;
  badge: string;
  title: string;
  dailyDate: string | null;
  ledgerRange: { startDate: string; endDate: string } | null;
}

const STANDALONE_RE = /^Notes\/(.+)\.md$/;

const EMPTY_COPY: Record<NoteCategory, [string, string]> = {
  daily: ["No daily notes yet", "Select Today to start today's reflection."],
  periodic: [
    "No periodic notes yet",
    "Weekly and monthly reviews will appear here.",
  ],
  notes: [
    "No standalone notes yet",
    "Select New Note to create a Markdown note.",
  ],
};

function fmt(dateStr: string, pattern: string): string {
  const d = parseISO(dateStr);
  return Number.isNaN(d.getTime()) ? dateStr : format(d, pattern);
}

export function formatNoteBadge(
  category: "daily" | "notes",
  idOrDate?: string,
): string {
  if (category === "daily") return `DAY-${idOrDate ?? ""}`;
  const short = idOrDate?.trim().slice(0, 4).toUpperCase();
  return short ? `NOTE-${short}` : "NOTE";
}

export function parseNoteDescriptor(
  path: string,
  fm?: NoteFrontmatter,
): ParsedNoteDescriptor | null {
  const dailyDate = parseDailyNoteDate(path);
  if (dailyDate) {
    return {
      path,
      category: "daily",
      badge: formatNoteBadge("daily", dailyDate),
      title: fmt(dailyDate, "EEE, MMM d, yyyy"),
      dailyDate,
      ledgerRange: { startDate: dailyDate, endDate: dailyDate },
    };
  }
  const periodic = parsePeriodicNote(path);
  if (periodic) {
    return {
      path: periodic.path,
      category: "periodic",
      badge: periodic.badge,
      title: periodic.title,
      dailyDate: null,
      ledgerRange: {
        startDate: periodic.startDate,
        endDate: periodic.endDate,
      },
    };
  }
  const note = STANDALONE_RE.exec(path);
  return note
    ? {
        path,
        category: "notes",
        badge: formatNoteBadge("notes", fm?.id),
        title: fm?.title?.trim() || note[1],
        dailyDate: null,
        ledgerRange: null,
      }
    : null;
}

export interface NotesListProps {
  files: VaultFileMeta[];
  frontmatterByPath: FrontmatterCache;
  category: NoteCategory;
  onCategoryChange: (next: NoteCategory) => void;
  selectedPath: string | null;
  onSelectPath: (path: string) => void;
  onOpenToday: () => void;
  onOpenWeekly?: () => void;
  onOpenMonthly?: () => void;
  onCreateNote: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (next: string) => void;
  onSearchFocus?: () => void;
  searchResults?: VaultSearchHit[];
  isSearching?: boolean;
  isCreating?: boolean;
  isLoading?: boolean;
}

export function NotesList({
  files,
  frontmatterByPath,
  category,
  onCategoryChange,
  selectedPath,
  onSelectPath,
  onOpenToday,
  onOpenWeekly,
  onOpenMonthly,
  onCreateNote,
  searchQuery = "",
  onSearchQueryChange,
  onSearchFocus,
  searchResults = [],
  isSearching = false,
  isCreating = false,
  isLoading = false,
}: NotesListProps) {
  const { trigger } = useHaptic();
  const isSearchActive = searchQuery.trim().length > 0;
  const items = files
    .map((file) => ({
      file,
      d: parseNoteDescriptor(file.path, frontmatterByPath[file.path]?.data),
    }))
    .filter(
      (e): e is { file: VaultFileMeta; d: ParsedNoteDescriptor } =>
        e.d !== null && e.d.category === category,
    )
    .sort((a, b) =>
      category === "notes"
        ? b.file.updatedAt.localeCompare(a.file.updatedAt)
        : b.d.path.localeCompare(a.d.path),
    );
  const [emptyTitle, emptyBody] = EMPTY_COPY[category];

  return (
    <aside
      aria-label="Notes list"
      className="flex h-full min-h-0 flex-col bg-card text-card-foreground"
    >
      <div className="shrink-0 space-y-3 border-b border-border/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold tracking-tight">Notes</h1>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenToday}
              className="relative before:absolute before:-inset-y-0.5 before:inset-x-0 md:before:hidden before:content-[''] h-10 md:h-8 gap-1.5 rounded-lg border-border bg-secondary px-2.5 text-xs font-medium text-foreground hover:bg-secondary/80"
            >
              <CalendarDays
                className="h-3.5 w-3.5"
                aria-hidden
                strokeWidth={2.25}
              />
              Today
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isCreating}
              onClick={onCreateNote}
              className="hidden md:inline-flex h-10 md:h-8 gap-1.5 rounded-lg bg-brand px-2.5 text-xs font-semibold text-brand-foreground hover:bg-brand/90"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden strokeWidth={2.25} />
              New Note
            </Button>
          </div>
        </div>
        <Tabs
          value={category}
          onValueChange={(v) => {
            trigger("toggle");
            onCategoryChange(v as NoteCategory);
          }}
        >
          <TabsList
            pillLayoutId="notes-filter-pill"
            size="sm"
            className="grid w-full grid-cols-3"
            aria-label="Note type filter"
          >
            <TabsTrigger
              value="daily"
              size="sm"
              className="before:absolute before:-inset-y-2 before:inset-x-0 md:before:hidden before:content-['']"
            >
              Daily
            </TabsTrigger>
            <TabsTrigger
              value="periodic"
              size="sm"
              className="before:absolute before:-inset-y-2 before:inset-x-0 md:before:hidden before:content-['']"
            >
              Periodic
            </TabsTrigger>
            <TabsTrigger
              value="notes"
              size="sm"
              className="before:absolute before:-inset-y-2 before:inset-x-0 md:before:hidden before:content-['']"
            >
              Notes
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {onSearchQueryChange && (
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
              strokeWidth={2.25}
            />
            <Input
              type="text"
              role="searchbox"
              aria-label="Search notes"
              placeholder="Search notes…"
              value={searchQuery}
              onFocus={onSearchFocus}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              className="h-10 md:h-8 rounded-lg border-border bg-background pl-8 pr-9 md:pr-8 text-base md:text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  trigger("tick");
                  onSearchQueryChange("");
                }}
                className="absolute right-1.5 top-1/2 before:absolute before:-inset-2 md:before:hidden before:content-[''] inline-flex h-7 w-7 md:h-5 md:w-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3 w-3" aria-hidden strokeWidth={2.25} />
              </button>
            )}
          </div>
        )}
        {!isSearchActive &&
          category === "periodic" &&
          (onOpenWeekly || onOpenMonthly) && (
            <div className="grid grid-cols-2 gap-1.5">
              {onOpenWeekly && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenWeekly}
                  className="relative before:absolute before:-inset-y-0.5 before:inset-x-0 md:before:hidden before:content-[''] h-10 md:h-8 rounded-lg border-border bg-secondary px-2 text-xs font-medium text-foreground hover:bg-secondary/80"
                >
                  This Week
                </Button>
              )}
              {onOpenMonthly && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenMonthly}
                  className="relative before:absolute before:-inset-y-0.5 before:inset-x-0 md:before:hidden before:content-[''] h-10 md:h-8 rounded-lg border-border bg-secondary px-2 text-xs font-medium text-foreground hover:bg-secondary/80"
                >
                  This Month
                </Button>
              )}
            </div>
          )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isSearchActive ? (
          <div className="space-y-2">
            {isSearching && (
              <p className="px-2 text-[11px] text-muted-foreground">
                Searching note bodies…
              </p>
            )}
            {searchResults.length === 0 ? (
              <div
                data-testid="notes-search-empty"
                className="flex flex-col items-center gap-1.5 px-4 py-10 text-center"
              >
                <Search
                  className="h-5 w-5 text-muted-foreground/70"
                  aria-hidden
                  strokeWidth={2.25}
                />
                <p className="text-sm font-medium">No matching notes</p>
                <p className="text-xs text-muted-foreground">
                  {isSearching
                    ? "Still scanning local note bodies…"
                    : "Try a different keyword or clear search."}
                </p>
              </div>
            ) : (
              <ul className="space-y-1">
                {searchResults.map((hit) => {
                  const badge =
                    parseNoteDescriptor(
                      hit.path,
                      frontmatterByPath[hit.path]?.data,
                    )?.badge ?? "NOTE";
                  return (
                    <li key={hit.path}>
                      <button
                        type="button"
                        aria-current={
                          selectedPath === hit.path ? "page" : undefined
                        }
                        onClick={() => onSelectPath(hit.path)}
                        className={cn(
                          "flex min-h-[44px] md:min-h-0 w-full flex-col items-start justify-center gap-0.5 rounded-lg border px-3 py-2.5 md:py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selectedPath === hit.path
                            ? "border-transparent bg-accent text-foreground ring-1 ring-inset ring-brand-text"
                            : "border-transparent hover:bg-secondary/50",
                        )}
                      >
                        <span className="w-full truncate text-sm font-medium">
                          {hit.title}
                        </span>
                        {hit.snippet && (
                          <span className="line-clamp-2 w-full text-xs text-muted-foreground">
                            {hit.snippet}
                          </span>
                        )}
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                          {badge}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : isLoading ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Loading notes…
          </p>
        ) : items.length === 0 ? (
          <div
            data-testid="notes-empty-state"
            className="flex flex-col items-center gap-1.5 px-4 py-10 text-center"
          >
            <FileText
              className="h-5 w-5 text-muted-foreground/70"
              aria-hidden
              strokeWidth={2.25}
            />
            <p className="text-sm font-medium">{emptyTitle}</p>
            <p className="text-xs text-muted-foreground">{emptyBody}</p>
          </div>
        ) : (
          <ul className="space-y-1">
            {items.map(({ d }) => (
              <li key={d.path}>
                <button
                  type="button"
                  aria-current={selectedPath === d.path ? "page" : undefined}
                  onClick={() => onSelectPath(d.path)}
                  className={cn(
                    "flex min-h-[44px] md:min-h-0 w-full flex-col items-start justify-center gap-0.5 rounded-lg border px-3 py-2.5 md:py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selectedPath === d.path
                      ? "border-transparent bg-accent text-foreground ring-1 ring-inset ring-brand-text"
                      : "border-transparent hover:bg-secondary/50",
                  )}
                >
                  <span className="w-full truncate text-sm font-medium">
                    {d.title}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                    {d.badge}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
