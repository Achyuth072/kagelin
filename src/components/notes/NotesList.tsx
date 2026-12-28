"use client";

import { addDays, endOfMonth, format, parseISO } from "date-fns";
import { CalendarDays, FileText, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { NoteFrontmatter } from "@/lib/vault/frontmatter";
import { parseDailyNoteDate } from "@/lib/vault/paths";
import type { VaultFileMeta } from "@/lib/vault/types";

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

const WEEKLY_RE = /^Journal\/Weekly\/(\d{4}-\d{2}-\d{2})\.md$/;
const MONTHLY_RE = /^Journal\/Monthly\/(\d{4}-\d{2})\.md$/;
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
  category: NoteCategory,
  idOrDate?: string,
  kind?: "weekly" | "monthly",
): string {
  if (category === "daily") return `DAY-${idOrDate ?? ""}`;
  if (category === "periodic") {
    return `${kind === "monthly" ? "MONTH" : "WEEK"}-${idOrDate ?? ""}`;
  }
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
  const week = WEEKLY_RE.exec(path);
  if (week) {
    const start = parseISO(week[1]);
    const endDate = Number.isNaN(start.getTime())
      ? week[1]
      : format(addDays(start, 6), "yyyy-MM-dd");
    return {
      path,
      category: "periodic",
      badge: formatNoteBadge("periodic", week[1], "weekly"),
      title: Number.isNaN(start.getTime())
        ? week[1]
        : `${format(start, "MMM d")} – ${fmt(endDate, "MMM d, yyyy")}`,
      dailyDate: null,
      ledgerRange: { startDate: week[1], endDate },
    };
  }
  const month = MONTHLY_RE.exec(path);
  if (month) {
    const startDate = `${month[1]}-01`;
    const start = parseISO(startDate);
    const endDate = Number.isNaN(start.getTime())
      ? startDate
      : format(endOfMonth(start), "yyyy-MM-dd");
    return {
      path,
      category: "periodic",
      badge: formatNoteBadge("periodic", month[1], "monthly"),
      title: fmt(startDate, "MMMM yyyy"),
      dailyDate: null,
      ledgerRange: { startDate, endDate },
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
  onCreateNote: () => void;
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
  onCreateNote,
  isCreating = false,
  isLoading = false,
}: NotesListProps) {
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
              className="h-8 gap-1.5 rounded-lg border-border bg-secondary px-2.5 text-xs font-medium text-foreground hover:bg-secondary/80"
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
              className="h-8 gap-1.5 rounded-lg bg-brand px-2.5 text-xs font-semibold text-brand-foreground hover:bg-brand/90"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden strokeWidth={2.25} />
              New Note
            </Button>
          </div>
        </div>
        <Tabs
          value={category}
          onValueChange={(v) => onCategoryChange(v as NoteCategory)}
        >
          <TabsList
            pillLayoutId="notes-filter-pill"
            size="sm"
            className="grid w-full grid-cols-3"
            aria-label="Note type filter"
          >
            <TabsTrigger value="daily" size="sm">
              Daily
            </TabsTrigger>
            <TabsTrigger value="periodic" size="sm">
              Periodic
            </TabsTrigger>
            <TabsTrigger value="notes" size="sm">
              Notes
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isLoading ? (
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
                    "flex w-full flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selectedPath === d.path
                      ? "border-border bg-secondary text-foreground"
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
