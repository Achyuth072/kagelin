"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { buildSettingsSectionHref } from "@/lib/settings/sections";
import { useTheme } from "next-themes";
import { format, parseISO } from "date-fns";
import {
  BookOpen,
  CalendarIcon,
  FileText,
  HomeIcon,
  CheckCircle2,
  ClipboardCopy,
  Columns,
  LogOut,
  FolderPlus,
  Keyboard,
  Monitor,
  Copy,
  Check,
  ListFilter,
  Layers,
  Clock,
  ArchiveRestore,
  RefreshCw,
  CalendarPlus,
  LayoutGridIcon,
  MoonIcon,
  PlusIcon,
  SettingsIcon,
  SunIcon,
  SearchX,
  GraduationCap,
  Trash2,
  Play,
  CalendarArrowUp,
  ArrowRight,
  Scissors,
  SlidersHorizontal,
  Award,
  Link2,
  X,
} from "lucide-react";
import { buildLogWinInput } from "@/components/tasks/LogWinPopover";
import { EmptyState } from "@/components/ui/EmptyState";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useTaskActions } from "@/components/TaskActionsProvider";
import { useProjectActions } from "@/components/ProjectActionsProvider";
import { useHabitActions } from "@/components/habits/HabitActionsProvider";
import { useCompletedTasks } from "@/components/CompletedTasksProvider";
import { useAuth } from "@/components/AuthProvider";
import { useSidebar } from "@/components/ui/sidebar";
import { SignOutConfirmation } from "@/components/auth/SignOutConfirmation";
import { DayCutDialog } from "@/components/tasks/DayCutDialog";
import { useOptionalPiP } from "@/components/providers/PiPProvider";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useUiStore } from "@/lib/store/uiStore";
import {
  useBackNavigation,
  runAfterModalBack,
} from "@/lib/hooks/useBackNavigation";
import { useAddMeetKagelin } from "@/lib/hooks/useAddMeetKagelin";
import { useCalendarStore } from "@/lib/calendar/store";
import { useTasks } from "@/lib/hooks/useTasks";
import { useProjects } from "@/lib/hooks/useProjects";
import { useAttachTaskLabels } from "@/lib/hooks/useLabels";
import { useHabits } from "@/lib/hooks/useHabits";
import { useCalendarEventsList } from "@/lib/hooks/useCalendarEventsList";
import { getHabitIcon } from "@/components/habits/shared/HabitIconPicker";
import type { Habit } from "@/lib/types/habit";
import type { Task } from "@/lib/types/task";
import { useQueryClient } from "@tanstack/react-query";
import { notify } from "@/lib/notify";
import { formatModChord } from "@/lib/utils/platform";
import { copyTodayAsMarkdown } from "@/lib/utils/today-markdown";
import { buildDayCutUpdate } from "@/lib/utils/day-cut";
import { ReadableText } from "@/components/encryption/ReadableText";
import { appendLinksToDescription } from "@/lib/utils/link-utils";
import { getBackspaceDismissKey } from "@/lib/utils/nlp-shared";
import {
  appendDurationToDescription,
  parseTaskDraft,
  type ParsedTaskDraft,
} from "@/lib/utils/nlp-task";
import { parseEventInput } from "@/lib/utils/nlp-event";
import { parseHabitInput } from "@/lib/utils/nlp-habit";
import { useCreateCalendarEvent } from "@/lib/hooks/useCalendarEventMutations";
import { useCreateHabit } from "@/lib/hooks/useHabitMutations";
import {
  CHECKLIST_PASTE_MAX_ITEMS,
  parseChecklistPaste,
} from "@/lib/utils/checklist-paste";
import {
  useCreateTask,
  useCreateTasks,
  useToggleTask,
  useUpdateTask,
  useDeleteTask,
} from "@/lib/hooks/useTaskMutations";
import { useTimerStore } from "@/lib/store/timerStore";
import { dailyNotePath } from "@/lib/vault/paths";
import { parseFrontmatter } from "@/lib/vault/frontmatter";
import { useOptionalVault } from "@/lib/vault/provider";
import { matchVaultMetadata } from "@/lib/vault/search";
import { createStandaloneNote } from "@/lib/vault/standalone";
import type { VaultFileMeta } from "@/lib/vault/types";
import { parseNoteDescriptor } from "@/components/notes/NotesList";
import { randomUuid } from "@/lib/utils/uuid";

interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface CommandSearchResultsProps {
  search: string;
  runCommand: (command: () => void) => void;
  setSelectedTaskId: (id: string | null) => void;
  openEditHabit: (habit: Habit) => void;
  setDate: (date: Date) => void;
}

const MAX_SEARCH_RESULTS_PER_GROUP = 8;
const MAX_BULK_PREVIEW_ITEMS = 5;

interface StagedBulkTask {
  raw: string;
  content: string;
  parsed: ParsedTaskDraft;
  dismissedKeys?: string[];
}

function buildQuickTaskCreateInput(draft: ParsedTaskDraft, clientId: string) {
  const withDuration =
    draft.durationMinutes != null
      ? appendDurationToDescription("", draft.durationMinutes)
      : "";
  const description =
    draft.links.length > 0
      ? appendLinksToDescription(withDuration, draft.links)
      : withDuration;
  return {
    content: draft.cleanedTitle,
    ...(description ? { description } : {}),
    ...(draft.priority != null ? { priority: draft.priority } : {}),
    ...(draft.projectId ? { project_id: draft.projectId } : {}),
    ...(draft.recurrence ? { recurrence: draft.recurrence } : {}),
    ...(draft.date && draft.dateField
      ? { [draft.dateField]: draft.date.toISOString() }
      : {}),
    _clientId: clientId,
  };
}

type CaptureMode = "task" | "event" | "habit" | "note";

function parseCaptureMode(trimmedStart: string): {
  mode: CaptureMode;
  raw: string;
} | null {
  if (!trimmedStart.startsWith(">")) return null;
  const eventMatch = /^>e(?:vent)?\s+([\s\S]*)$/i.exec(trimmedStart);
  if (eventMatch) {
    return { mode: "event", raw: eventMatch[1] };
  }
  const habitMatch = /^>h(?:abit)?\s+([\s\S]*)$/i.exec(trimmedStart);
  if (habitMatch) {
    return { mode: "habit", raw: habitMatch[1] };
  }
  const noteMatch = /^>n(?:ote)?\s+([\s\S]*)$/i.exec(trimmedStart);
  if (noteMatch) {
    return { mode: "note", raw: noteMatch[1] };
  }
  return { mode: "task", raw: trimmedStart.slice(1).trimStart() };
}

interface StagedBulkPaste {
  items: StagedBulkTask[];
  truncated: boolean;
}

// Rendered on open so data hooks fetch on demand rather than on page load.
function CommandSearchResults({
  search,
  runCommand,
  setSelectedTaskId,
  openEditHabit,
  setDate,
}: CommandSearchResultsProps) {
  const router = useRouter();
  const { data: tasks = [] } = useTasks();
  const { data: habits = [] } = useHabits();
  const events = useCalendarEventsList();
  const vault = useOptionalVault();
  const [vaultFiles, setVaultFiles] = React.useState<VaultFileMeta[]>([]);
  const [noteTitleByPath, setNoteTitleByPath] = React.useState<
    Record<string, string>
  >({});
  const [remoteNoteHits, setRemoteNoteHits] = React.useState<
    Array<{ path: string; title: string }>
  >([]);

  React.useEffect(() => {
    const adapter = vault?.adapter;
    if (!adapter || vault.status !== "ready") return;
    let cancelled = false;
    void adapter
      .listFiles()
      .then((listed) => {
        if (cancelled) return;
        setVaultFiles(listed);
        // Hydrate standalone frontmatter titles locally; skip on remote REST adapters
        // that provide server-side search to avoid N+1 GET requests.
        if (adapter.search || typeof adapter.readFile !== "function") return;
        const standalone = listed
          .filter(
            (f) =>
              f.kind === "note" &&
              f.path.startsWith("Notes/") &&
              f.path.endsWith(".md"),
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, 50);
        if (standalone.length === 0) return;
        void Promise.all(
          standalone.map(async (file) => {
            const res = await adapter.readFile(file.path).catch(() => null);
            const title = res
              ? parseFrontmatter(res.content).frontmatter.title?.trim()
              : undefined;
            return title ? ([file.path, title] as const) : null;
          }),
        ).then((entries) => {
          if (cancelled) return;
          const next: Record<string, string> = {};
          for (const entry of entries) {
            if (entry) next[entry[0]] = entry[1];
          }
          setNoteTitleByPath(next);
        });
      })
      .catch(() => {
        if (!cancelled) setVaultFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [vault?.adapter, vault?.status, vault?.vaultRevision]);

  const trimmed = search.trim();
  const lower = trimmed.toLowerCase();
  const isTaskOnly = lower.startsWith("t:");
  const isHabitOnly = lower.startsWith("h:");
  const isEventOnly = lower.startsWith("e:");
  const isNoteOnly = lower.startsWith("n:");
  const hasTypePrefix = isTaskOnly || isHabitOnly || isEventOnly || isNoteOnly;
  const rawTerm = hasTypePrefix ? trimmed.slice(2).trim() : trimmed;
  const searchTerm = rawTerm.toLowerCase();

  React.useEffect(() => {
    const adapter = vault?.adapter;
    if (
      !adapter?.search ||
      vault?.status !== "ready" ||
      !rawTerm ||
      isTaskOnly ||
      isHabitOnly ||
      isEventOnly
    ) {
      setRemoteNoteHits([]);
      return;
    }
    let cancelled = false;
    void adapter
      .search(rawTerm)
      .then((hits) => {
        if (cancelled) return;
        setRemoteNoteHits(
          hits.slice(0, MAX_SEARCH_RESULTS_PER_GROUP).map((hit) => ({
            path: hit.path,
            title: hit.title,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setRemoteNoteHits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    vault?.adapter,
    vault?.status,
    vault?.vaultRevision,
    rawTerm,
    isTaskOnly,
    isHabitOnly,
    isEventOnly,
  ]);

  const filteredTasks =
    isHabitOnly || isEventOnly || isNoteOnly
      ? []
      : !searchTerm
        ? tasks.slice(0, MAX_SEARCH_RESULTS_PER_GROUP)
        : tasks
            .filter((task) =>
              (task.content ?? "").toLowerCase().includes(searchTerm),
            )
            .slice(0, MAX_SEARCH_RESULTS_PER_GROUP);

  const filteredHabits =
    isTaskOnly || isEventOnly || isNoteOnly
      ? []
      : !searchTerm
        ? habits.slice(0, MAX_SEARCH_RESULTS_PER_GROUP)
        : habits
            .filter((habit) =>
              (habit.name ?? "").toLowerCase().includes(searchTerm),
            )
            .slice(0, MAX_SEARCH_RESULTS_PER_GROUP);

  const filteredEvents =
    isTaskOnly || isHabitOnly || isNoteOnly
      ? []
      : !searchTerm
        ? events.slice(0, MAX_SEARCH_RESULTS_PER_GROUP)
        : events
            .filter((event) =>
              (event.title ?? "").toLowerCase().includes(searchTerm),
            )
            .slice(0, MAX_SEARCH_RESULTS_PER_GROUP);

  const noteTitles: Record<string, string> = {};
  for (const file of vaultFiles) {
    const hydratedTitle = noteTitleByPath[file.path];
    const desc = parseNoteDescriptor(
      file.path,
      hydratedTitle ? { title: hydratedTitle } : undefined,
    );
    if (desc) noteTitles[file.path] = desc.title;
  }

  const filteredNotes =
    isTaskOnly || isHabitOnly || isEventOnly
      ? []
      : !searchTerm
        ? vaultFiles
            .filter((file) => file.kind === "note" && file.path.endsWith(".md"))
            .sort(
              (a, b) =>
                b.updatedAt.localeCompare(a.updatedAt) ||
                b.path.localeCompare(a.path),
            )
            .slice(0, MAX_SEARCH_RESULTS_PER_GROUP)
            .map((file) => ({
              path: file.path,
              title: noteTitles[file.path] || file.path,
            }))
        : (() => {
            const localHits = matchVaultMetadata(
              vaultFiles,
              rawTerm,
              noteTitles,
            ).map((hit) => ({ path: hit.path, title: hit.title }));
            if (remoteNoteHits.length === 0) {
              return localHits.slice(0, MAX_SEARCH_RESULTS_PER_GROUP);
            }
            const seen = new Set(localHits.map((h) => h.path));
            const merged = [...localHits];
            for (const hit of remoteNoteHits) {
              if (!seen.has(hit.path)) {
                seen.add(hit.path);
                merged.push(hit);
              }
            }
            return merged.slice(0, MAX_SEARCH_RESULTS_PER_GROUP);
          })();

  const taskItems = filteredTasks.map((task) => (
    <CommandItem
      key={task.id}
      // Ids and content in value keep individual items matchable and navigable in cmdk.
      value={`task-${task.id} ${task.content ?? ""}`}
      keywords={
        task.content === null
          ? []
          : [task.content, `t:${task.content}`, `t: ${task.content}`]
      }
      onSelect={() =>
        runCommand(() => {
          setSelectedTaskId(task.id);
          router.push("/");
        })
      }
    >
      <CheckCircle2 strokeWidth={2.25} />
      <span>
        <ReadableText text={task.content} />
      </span>
    </CommandItem>
  ));

  const habitItems = filteredHabits.map((habit) => {
    const Icon = getHabitIcon(habit.icon);
    return (
      <CommandItem
        key={habit.id}
        value={`habit-${habit.id} ${habit.name ?? ""}`}
        keywords={
          habit.name === null
            ? []
            : [habit.name, `h:${habit.name}`, `h: ${habit.name}`]
        }
        onSelect={() => runCommand(() => openEditHabit(habit))}
      >
        <Icon strokeWidth={2.25} />
        <span>
          <ReadableText text={habit.name} />
        </span>
      </CommandItem>
    );
  });

  const eventItems = filteredEvents.map((event) => (
    <CommandItem
      key={event.id}
      value={`event-${event.id} ${event.title ?? ""}`}
      keywords={
        event.title === null
          ? []
          : [event.title, `e:${event.title}`, `e: ${event.title}`]
      }
      onSelect={() =>
        runCommand(() => {
          // Local-time parse avoids timezone shift on UTC-stored all-day dates.
          setDate(parseISO(event.date.slice(0, 10)));
          router.push("/calendar");
        })
      }
    >
      <CalendarIcon strokeWidth={2.25} />
      <span>
        <ReadableText text={event.title} />
      </span>
    </CommandItem>
  ));

  const noteItems = filteredNotes.map((note) => {
    const stem = note.path
      .slice(note.path.lastIndexOf("/") + 1)
      .replace(/\.md$/i, "");
    const spacedStem = stem.replace(/[-_]+/g, " ");
    return (
      <CommandItem
        key={note.path}
        value={`note-${note.path} ${note.title}`}
        keywords={[
          note.title,
          note.path,
          stem,
          spacedStem,
          `n:${note.title}`,
          `n: ${note.title}`,
          `n:${stem}`,
          `n: ${stem}`,
          `n:${spacedStem}`,
          `n: ${spacedStem}`,
        ]}
        onSelect={() =>
          runCommand(() => {
            router.push(`/notes?path=${encodeURIComponent(note.path)}`);
          })
        }
      >
        <FileText strokeWidth={2.25} />
        <span>{note.title}</span>
      </CommandItem>
    );
  });

  if (search.length === 0) return null;

  return (
    <>
      {taskItems.length > 0 && (
        <CommandGroup heading="Tasks">{taskItems}</CommandGroup>
      )}
      {habitItems.length > 0 && (
        <CommandGroup heading="Habits">{habitItems}</CommandGroup>
      )}
      {eventItems.length > 0 && (
        <CommandGroup heading="Events">{eventItems}</CommandGroup>
      )}
      {noteItems.length > 0 && (
        <CommandGroup heading="Notes">{noteItems}</CommandGroup>
      )}
    </>
  );
}

export function CommandMenu({ open, onOpenChange }: CommandMenuProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: tasks = [] } = useTasks();
  const { data: projects = [] } = useProjects();
  const [showSignOutConfirm, setShowSignOutConfirm] = React.useState(false);
  const { setTheme, resolvedTheme } = useTheme();
  const { openAddTask } = useTaskActions();
  const { openCreateProject } = useProjectActions();
  const { openAddHabit, openEditHabit } = useHabitActions();
  const { openCreateEvent, setDate } = useCalendarStore();
  const { openSheet: openCompletedSheet } = useCompletedTasks();
  const { user, signOut, isGuestMode } = useAuth();
  const { toggleSidebar } = useSidebar();
  const pip = useOptionalPiP();
  const vault = useOptionalVault();
  const isPiPActive = pip?.isPiPActive ?? false;
  const openPiP = pip?.openPiP ?? (async () => null);
  const closePiP = pip?.closePiP ?? (() => {});
  const isMobile = useMediaQuery("(max-width: 640px)");
  const setShortcutsHelpOpen = useUiStore(
    (state) => state.setShortcutsHelpOpen,
  );
  const setSortBy = useUiStore((state) => state.setSortBy);
  const setGroupBy = useUiStore((state) => state.setGroupBy);
  const setArchivedProjectsOpen = useUiStore(
    (state) => state.setArchivedProjectsOpen,
  );
  const dayCutOpen = useUiStore((state) => state.dayCutOpen);
  const setDayCutOpen = useUiStore((state) => state.setDayCutOpen);
  const setSelectedTaskId = useUiStore((state) => state.setSelectedTaskId);
  const toggleQuietChrome = useUiStore((state) => state.toggleQuietChrome);
  const { addAndOpen: addMeetKagelin } = useAddMeetKagelin();
  const [copied, setCopied] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [selectedValue, setSelectedValue] = React.useState("");
  const [actionTargetTask, setActionTargetTask] = React.useState<Task | null>(
    null,
  );
  const [isLogWinMode, setIsLogWinMode] = React.useState(false);
  const [stagedBulkPaste, setStagedBulkPaste] =
    React.useState<StagedBulkPaste | null>(null);
  const [dismissedQuickCaptureKeys, setDismissedQuickCaptureKeys] =
    React.useState<string[]>([]);

  const createTask = useCreateTask();
  const createTasks = useCreateTasks();
  const createCalendarEvent = useCreateCalendarEvent();
  const createHabit = useCreateHabit();
  const attachTaskLabels = useAttachTaskLabels();
  const toggleTask = useToggleTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const setActiveTaskId = useTimerStore((state) => state.setActiveTaskId);

  React.useEffect(() => {
    if (!open) {
      setActionTargetTask(null);
      setIsLogWinMode(false);
      setStagedBulkPaste(null);
      setDismissedQuickCaptureKeys([]);
      setSearch("");
      setSelectedValue("");
    }
  }, [open]);

  const trimmedStart = search.trimStart();
  const capture =
    !actionTargetTask && !isLogWinMode ? parseCaptureMode(trimmedStart) : null;
  const captureMode = capture?.mode ?? null;
  const isQuickCapture = capture !== null;
  const rawQuickCapture = capture?.raw ?? "";
  const parsedQuickCapture =
    captureMode === "task"
      ? parseTaskDraft(rawQuickCapture, new Date(), {
          projects,
          dismissedKeys: dismissedQuickCaptureKeys,
        })
      : null;
  const parsedQuickEvent =
    captureMode === "event"
      ? parseEventInput(rawQuickCapture, new Date())
      : null;
  const parsedQuickHabit =
    captureMode === "habit"
      ? parseHabitInput(rawQuickCapture, { isGuestMode })
      : null;

  const trimmedSearch = search.trim();
  const lowerSearch = trimmedSearch.toLowerCase();
  const showFallbackCreate =
    !actionTargetTask &&
    !isLogWinMode &&
    captureMode === null &&
    trimmedSearch.length > 0 &&
    !lowerSearch.startsWith("h:") &&
    !lowerSearch.startsWith("e:") &&
    !lowerSearch.startsWith("n:");

  const handleLogWin = (content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    createTask.mutate(buildLogWinInput(trimmed));
    notify.success("Win logged");
    setIsLogWinMode(false);
    setSearch("");
    onOpenChange(false);
  };

  const handleCreateNewNote = () => {
    const adapter = vault?.adapter;
    if (!adapter || vault.status !== "ready") {
      notify.error("Local note storage is unavailable");
      return;
    }
    router.push("/notes?new=1");
  };

  const handleCreateQuickNote = async (
    inputText: string,
    keepOpen: boolean,
  ) => {
    const cleanTitle = inputText.trim();
    if (!cleanTitle) {
      if (!keepOpen) {
        runCommand(() => handleCreateNewNote());
      }
      return;
    }
    const adapter = vault?.adapter;
    if (!adapter || vault.status !== "ready") {
      notify.error("Local note storage is unavailable");
      return;
    }
    try {
      await createStandaloneNote(adapter, undefined, cleanTitle, "");
      vault.notifyVaultChanged?.();
      notify.success("Note created");
      if (keepOpen) {
        setSearch(">n ");
      } else {
        setSearch("");
        onOpenChange(false);
      }
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Failed to create note",
      );
    }
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    const nextCapture = parseCaptureMode(value.trimStart());
    if (nextCapture?.mode !== "task" || !nextCapture.raw.trim()) {
      if (dismissedQuickCaptureKeys.length > 0) {
        setDismissedQuickCaptureKeys([]);
      }
    }
    if (stagedBulkPaste && nextCapture?.mode !== "task") {
      setStagedBulkPaste(null);
    }
  };

  const dismissQuickCaptureToken = (key: string) => {
    setDismissedQuickCaptureKeys((prev) =>
      prev.includes(key) ? prev : [...prev, key],
    );
  };

  const dismissBulkToken = (itemIndex: number, key: string) => {
    setStagedBulkPaste((prev) => {
      if (!prev) return prev;
      const now = new Date();
      return {
        ...prev,
        items: prev.items.map((item, idx) => {
          if (idx !== itemIndex) return item;
          const prevKeys = item.dismissedKeys ?? [];
          const nextKeys = prevKeys.includes(key)
            ? prevKeys
            : [...prevKeys, key];
          const nlp = parseTaskDraft(item.raw, now, {
            projects,
            dismissedKeys: nextKeys,
          });
          return {
            ...item,
            content: nlp.cleanedTitle,
            parsed: nlp,
            dismissedKeys: nextKeys,
          };
        }),
      };
    });
  };

  const handleInputPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (captureMode !== "task") return;
    const text = e.clipboardData.getData("text/plain");
    const parsed = parseChecklistPaste(text);
    if (parsed.items.length < 2) return;

    e.preventDefault();
    const now = new Date();
    const items: StagedBulkTask[] = parsed.items.map((raw) => {
      const nlp = parseTaskDraft(raw, now, { projects });
      return {
        raw,
        content: nlp.cleanedTitle,
        parsed: nlp,
      };
    });
    setStagedBulkPaste({
      items,
      truncated: parsed.truncated,
    });
  };

  const handleCreateBulkTasks = (keepOpen: boolean) => {
    if (!stagedBulkPaste || stagedBulkPaste.items.length === 0) return;
    const labelAttachments: Array<{ taskId: string; names: string[] }> = [];
    const payloads = stagedBulkPaste.items.map((item) => {
      const clientId = randomUuid();
      if (item.parsed.labels.length > 0) {
        labelAttachments.push({ taskId: clientId, names: item.parsed.labels });
      }
      return buildQuickTaskCreateInput(item.parsed, clientId);
    });
    if (labelAttachments.length > 0) {
      createTasks.mutate(payloads, {
        onSuccess: () => {
          for (const attachment of labelAttachments) {
            attachTaskLabels.mutate(attachment);
          }
        },
      });
    } else {
      createTasks.mutate(payloads);
    }
    const count = payloads.length;
    notify.success(
      stagedBulkPaste.truncated
        ? `Created first ${count} tasks (limit reached)`
        : `Created ${count} tasks`,
    );
    setStagedBulkPaste(null);
    if (keepOpen) {
      setSearch("> ");
    } else {
      setSearch("");
      onOpenChange(false);
    }
  };

  const handleCreateQuickTask = (inputText: string, keepOpen: boolean) => {
    const cleanRaw = inputText.trim();
    if (!cleanRaw) return;
    const parsed = parseTaskDraft(cleanRaw, new Date(), {
      projects,
      dismissedKeys: dismissedQuickCaptureKeys,
    });
    const clientId = randomUuid();
    if (parsed.labels.length > 0) {
      createTask.mutate(buildQuickTaskCreateInput(parsed, clientId), {
        onSuccess: () => {
          attachTaskLabels.mutate({
            taskId: clientId,
            names: parsed.labels,
          });
        },
      });
    } else {
      createTask.mutate(buildQuickTaskCreateInput(parsed, clientId));
    }
    notify.success("Task created");
    setDismissedQuickCaptureKeys([]);
    if (keepOpen) {
      setSearch("> ");
    } else {
      setSearch("");
      onOpenChange(false);
    }
  };

  const handleCreateQuickEvent = (inputText: string, keepOpen: boolean) => {
    const cleanRaw = inputText.trim();
    if (!cleanRaw) return;
    const parsed = parseEventInput(cleanRaw, new Date());
    const start = parsed.start ?? new Date();
    const durationMs =
      !parsed.allDay && parsed.durationMinutes !== undefined
        ? parsed.durationMinutes * 60_000
        : 3_600_000;
    const end = parsed.end ?? new Date(start.getTime() + durationMs);
    createCalendarEvent.mutate({
      title: parsed.title,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      all_day: parsed.allDay,
      recurrence_rule: parsed.recurrenceRule ?? undefined,
    });
    notify.success("Event created");
    if (keepOpen) {
      setSearch(">e ");
    } else {
      setSearch("");
      onOpenChange(false);
    }
  };

  const handleCreateQuickHabit = (inputText: string, keepOpen: boolean) => {
    const cleanRaw = inputText.trim();
    if (!cleanRaw) return;
    const parsed = parseHabitInput(cleanRaw, { isGuestMode });
    createHabit.mutate({
      name: parsed.name,
      habit_type: parsed.habit_type,
      ...(parsed.frequency_count !== undefined
        ? { frequency_count: parsed.frequency_count }
        : {}),
      ...(parsed.frequency_period !== undefined
        ? { frequency_period: parsed.frequency_period }
        : {}),
      ...(parsed.frequency_days !== undefined
        ? { frequency_days: parsed.frequency_days }
        : {}),
      ...(parsed.target_type !== undefined
        ? { target_type: parsed.target_type }
        : {}),
      ...(parsed.target_value !== undefined
        ? { target_value: parsed.target_value }
        : {}),
      ...(parsed.unit !== undefined ? { unit: parsed.unit } : {}),
      ...(parsed.reminder_time !== undefined
        ? { reminder_time: parsed.reminder_time }
        : {}),
      ...(parsed.reminder_days !== undefined
        ? { reminder_days: parsed.reminder_days }
        : {}),
      ...(parsed.allow_focus_timer ? { allow_focus_timer: true } : {}),
    });
    notify.success("Habit created");
    if (keepOpen) {
      setSearch(">h ");
    } else {
      setSearch("");
      onOpenChange(false);
    }
  };

  useBackNavigation(open, () => onOpenChange(false));

  const runCommand = (command: () => void) => {
    onOpenChange(false);
    runAfterModalBack(command);
  };

  const syncSelectedValue = () => {
    requestAnimationFrame(() => {
      const el = document.querySelector('[cmdk-item][aria-selected="true"]');
      const val = el?.getAttribute("data-value") ?? "";
      setSelectedValue(val);
    });
  };

  const handleDialogKeyDown = (e: React.KeyboardEvent) => {
    if (actionTargetTask) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setActionTargetTask(null);
        return;
      }
      if (e.key === "Backspace" && search === "") {
        setActionTargetTask(null);
        return;
      }
    }

    if (stagedBulkPaste) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setStagedBulkPaste(null);
        return;
      }
      if (isQuickCapture && e.key === "Enter") {
        e.preventDefault();
        handleCreateBulkTasks(e.metaKey || e.ctrlKey);
        return;
      }
    }

    if (
      e.key === "Backspace" &&
      captureMode === "task" &&
      !stagedBulkPaste &&
      parsedQuickCapture &&
      e.target instanceof HTMLInputElement
    ) {
      const prefixOffset = search.length - rawQuickCapture.length;
      const selStart =
        e.target.selectionStart !== null
          ? e.target.selectionStart - prefixOffset
          : null;
      const selEnd =
        e.target.selectionEnd !== null
          ? e.target.selectionEnd - prefixOffset
          : null;
      const key = getBackspaceDismissKey(
        parsedQuickCapture.tokens,
        selStart,
        selEnd,
      );
      if (key) {
        e.preventDefault();
        dismissQuickCaptureToken(key);
        return;
      }
    }

    if (isQuickCapture && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (captureMode === "event") {
        handleCreateQuickEvent(rawQuickCapture, true);
      } else if (captureMode === "habit") {
        handleCreateQuickHabit(rawQuickCapture, true);
      } else if (captureMode === "note") {
        void handleCreateQuickNote(rawQuickCapture, true);
      } else if (captureMode === "task") {
        handleCreateQuickTask(rawQuickCapture, true);
      }
      return;
    }

    if (!actionTargetTask && e.key === "ArrowRight") {
      const target = e.target as HTMLInputElement | null;
      const isAtInputEnd =
        !target ||
        target.tagName !== "INPUT" ||
        target.selectionStart === target.value.length;
      if (isAtInputEnd) {
        const el = document.querySelector('[cmdk-item][aria-selected="true"]');
        const currentVal = el?.getAttribute("data-value") ?? selectedValue;
        if (currentVal.startsWith("task-")) {
          e.preventDefault();
          const taskId = currentVal.slice(5).split(" ")[0];
          const matched = tasks.find((t) => t.id === taskId);
          if (matched) {
            setActionTargetTask(matched);
            setSearch("");
          }
        }
      }
    }
  };

  return (
    <>
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        onEscapeKeyDown={(e) => {
          if (stagedBulkPaste) {
            e.preventDefault();
            setStagedBulkPaste(null);
            return;
          }
          if (actionTargetTask) {
            e.preventDefault();
            setActionTargetTask(null);
            return;
          }
          if (isLogWinMode) {
            e.preventDefault();
            setIsLogWinMode(false);
            setSearch("");
          }
        }}
      >
        <div
          onKeyDown={handleDialogKeyDown}
          onKeyUp={syncSelectedValue}
          onMouseMove={syncSelectedValue}
          className="contents"
        >
          {actionTargetTask && (
            <div className="flex items-center justify-between border-b border-border bg-secondary px-3 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  strokeWidth={2.25}
                />
                <span className="truncate font-medium">
                  <ReadableText text={actionTargetTask.content} />
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActionTargetTask(null)}
                className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
              >
                Esc back
              </button>
            </div>
          )}
          {isLogWinMode && (
            <div className="flex items-center justify-between border-b border-border bg-secondary px-3 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Award
                  className="h-3.5 w-3.5 shrink-0 text-brand-text"
                  strokeWidth={2.25}
                />
                <span className="truncate font-medium">Log a Win</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsLogWinMode(false);
                  setSearch("");
                }}
                className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
              >
                Esc back
              </button>
            </div>
          )}
          <CommandInput
            placeholder={
              actionTargetTask
                ? "Filter task actions..."
                : isLogWinMode
                  ? "What did you finish today?"
                  : captureMode === "event"
                    ? "Lunch tomorrow 1-2pm weekly..."
                    : captureMode === "habit"
                      ? "Read 20m daily at 8am..."
                      : captureMode === "note"
                        ? "Meeting notes..."
                        : isMobile
                          ? "Type a command or search..."
                          : "Type a command or search, > task, >e event, >h habit, >n note, or t:, h:, e:, n:..."
            }
            value={search}
            onValueChange={handleSearchChange}
            onPaste={handleInputPaste}
          />
          <CommandList className="pb-2">
            {!isQuickCapture && (
              <CommandEmpty>
                <EmptyState
                  icon={SearchX}
                  title="No results found"
                  description="Try a different search term or prefix (t:, h:, e:, n:)."
                  className="py-8 gap-3"
                />
              </CommandEmpty>
            )}

            {actionTargetTask ? (
              <CommandGroup heading="Task Actions">
                <CommandItem
                  onSelect={() =>
                    runCommand(() => {
                      setSelectedTaskId(actionTargetTask.id);
                      router.push("/");
                    })
                  }
                >
                  <ArrowRight strokeWidth={2.25} />
                  <span>Open task</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    toggleTask.mutate({
                      id: actionTargetTask.id,
                      is_completed: !actionTargetTask.is_completed,
                    });
                    onOpenChange(false);
                  }}
                >
                  <CheckCircle2 strokeWidth={2.25} />
                  <span>
                    {actionTargetTask.is_completed
                      ? "Mark incomplete"
                      : "Mark done"}
                  </span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    updateTask.mutate({
                      id: actionTargetTask.id,
                      ...buildDayCutUpdate("today"),
                    });
                    notify.success("Moved to Today");
                    onOpenChange(false);
                  }}
                >
                  <CalendarArrowUp strokeWidth={2.25} />
                  <span>Move to Today</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    updateTask.mutate({
                      id: actionTargetTask.id,
                      ...buildDayCutUpdate("tomorrow"),
                    });
                    notify.success("Moved to Tomorrow");
                    onOpenChange(false);
                  }}
                >
                  <CalendarPlus strokeWidth={2.25} />
                  <span>Move to Tomorrow</span>
                </CommandItem>
                <CommandItem
                  onSelect={() =>
                    runCommand(() => {
                      setActiveTaskId(actionTargetTask.id);
                      router.push("/focus");
                    })
                  }
                >
                  <Play strokeWidth={2.25} />
                  <span>Start Focus session</span>
                </CommandItem>
                <CommandItem
                  onSelect={() => {
                    deleteTask.mutate(actionTargetTask.id);
                    onOpenChange(false);
                  }}
                  className="sumi-red-action"
                >
                  <Trash2 className="text-destructive" strokeWidth={2.25} />
                  <span>Delete task</span>
                </CommandItem>
              </CommandGroup>
            ) : isLogWinMode ? (
              trimmedSearch ? (
                <CommandGroup heading="Log a Win">
                  <CommandItem
                    forceMount
                    value={`log-win-${trimmedSearch}`}
                    onSelect={() => handleLogWin(trimmedSearch)}
                  >
                    <Award className="text-brand-text" strokeWidth={2.25} />
                    <span>Log win: &ldquo;{trimmedSearch}&rdquo;</span>
                  </CommandItem>
                </CommandGroup>
              ) : null
            ) : (
              <>
                {isQuickCapture && (
                  <CommandGroup
                    forceMount
                    heading={
                      captureMode === "event"
                        ? "Quick Event"
                        : captureMode === "habit"
                          ? "Quick Habit"
                          : captureMode === "note"
                            ? "Quick Note"
                            : "Quick Capture"
                    }
                  >
                    {captureMode === "event" ? (
                      <CommandItem
                        forceMount
                        value="quick-capture-event-create"
                        className="flex-col items-stretch gap-1.5"
                        onSelect={() =>
                          handleCreateQuickEvent(rawQuickCapture, false)
                        }
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CalendarPlus strokeWidth={2.25} />
                          <span className="font-medium shrink-0 whitespace-nowrap">
                            Create event:
                          </span>
                          <span className="truncate min-w-0 flex-1">
                            {parsedQuickEvent?.title ||
                              rawQuickCapture.trim() ||
                              "Type an event title…"}
                          </span>
                        </div>
                        {parsedQuickEvent &&
                          parsedQuickEvent.tokens.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap pl-7.5">
                              {parsedQuickEvent.tokens.map((token) => (
                                <span
                                  key={token.key}
                                  className="font-mono text-[11px] bg-secondary border border-border rounded px-1.5 py-0.5"
                                >
                                  {token.label}
                                </span>
                              ))}
                            </div>
                          )}
                      </CommandItem>
                    ) : captureMode === "habit" ? (
                      <CommandItem
                        forceMount
                        value="quick-capture-habit-create"
                        className="flex-col items-stretch gap-1.5"
                        onSelect={() =>
                          handleCreateQuickHabit(rawQuickCapture, false)
                        }
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <PlusIcon strokeWidth={2.25} />
                          <span className="font-medium shrink-0 whitespace-nowrap">
                            Create habit:
                          </span>
                          <span className="truncate min-w-0 flex-1">
                            {parsedQuickHabit?.name ||
                              rawQuickCapture.trim() ||
                              "Type a habit name…"}
                          </span>
                        </div>
                        {parsedQuickHabit &&
                          parsedQuickHabit.tokens.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap pl-7.5">
                              {parsedQuickHabit.tokens.map((token) => (
                                <span
                                  key={token.key}
                                  className="font-mono text-[11px] bg-secondary border border-border rounded px-1.5 py-0.5"
                                >
                                  {token.label}
                                </span>
                              ))}
                            </div>
                          )}
                      </CommandItem>
                    ) : captureMode === "note" ? (
                      <CommandItem
                        forceMount
                        value="quick-capture-note-create"
                        className="flex-col items-stretch gap-1.5"
                        onSelect={() =>
                          void handleCreateQuickNote(rawQuickCapture, false)
                        }
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText strokeWidth={2.25} />
                          <span className="font-medium shrink-0 whitespace-nowrap">
                            Create note:
                          </span>
                          <span className="truncate min-w-0 flex-1">
                            {rawQuickCapture.trim() || "Type a note title…"}
                          </span>
                        </div>
                      </CommandItem>
                    ) : stagedBulkPaste ? (
                      <>
                        <CommandItem
                          forceMount
                          value="quick-capture-bulk-create"
                          onSelect={() => handleCreateBulkTasks(false)}
                        >
                          <PlusIcon strokeWidth={2.25} />
                          <span className="font-medium">
                            Create {stagedBulkPaste.items.length} tasks
                          </span>
                          {stagedBulkPaste.truncated && (
                            <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                              first {CHECKLIST_PASTE_MAX_ITEMS}
                            </span>
                          )}
                        </CommandItem>
                        <div className="px-2 pb-1.5 pt-1 space-y-1">
                          {stagedBulkPaste.items
                            .slice(0, MAX_BULK_PREVIEW_ITEMS)
                            .map((item, idx) => (
                              <div
                                key={`${idx}-${item.raw}`}
                                className="flex items-center justify-between gap-2 rounded px-2 py-0.5 text-xs text-muted-foreground"
                              >
                                <span className="truncate">{item.content}</span>
                                {item.parsed.tokens.length > 0 && (
                                  <span className="shrink-0 flex items-center gap-1 flex-wrap justify-end">
                                    {item.parsed.tokens.map((token) => (
                                      <TokenPreviewChip
                                        key={token.key}
                                        token={token}
                                        variant="bulk"
                                        onDismiss={(key) =>
                                          dismissBulkToken(idx, key)
                                        }
                                      />
                                    ))}
                                  </span>
                                )}
                              </div>
                            ))}
                          {stagedBulkPaste.items.length >
                            MAX_BULK_PREVIEW_ITEMS && (
                            <div className="px-2 text-[11px] font-mono text-muted-foreground">
                              +
                              {stagedBulkPaste.items.length -
                                MAX_BULK_PREVIEW_ITEMS}{" "}
                              more
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <CommandItem
                        forceMount
                        value="quick-capture-create"
                        className="flex-col items-stretch gap-1.5"
                        onSelect={() =>
                          handleCreateQuickTask(rawQuickCapture, false)
                        }
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <PlusIcon strokeWidth={2.25} />
                          <span className="font-medium shrink-0 whitespace-nowrap">
                            Create task:
                          </span>
                          <span className="truncate min-w-0 flex-1">
                            {parsedQuickCapture
                              ? parsedQuickCapture.cleanedTitle
                              : rawQuickCapture.trim() || "Type a task title…"}
                          </span>
                        </div>
                        {parsedQuickCapture &&
                          parsedQuickCapture.tokens.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap pl-7.5">
                              {parsedQuickCapture.tokens.map((token) => (
                                <TokenPreviewChip
                                  key={token.key}
                                  token={token}
                                  variant="quick"
                                  onDismiss={dismissQuickCaptureToken}
                                />
                              ))}
                            </div>
                          )}
                      </CommandItem>
                    )}
                  </CommandGroup>
                )}

                {search === "" && (
                  <>
                    <CommandGroup heading="Filter by Type">
                      <CommandItem onSelect={() => setSearch("t: ")}>
                        <CheckCircle2 strokeWidth={2.25} />
                        <span>Filter Tasks (t:)</span>
                        <CommandShortcut>t:</CommandShortcut>
                      </CommandItem>
                      <CommandItem onSelect={() => setSearch("h: ")}>
                        <Layers strokeWidth={2.25} />
                        <span>Filter Habits (h:)</span>
                        <CommandShortcut>h:</CommandShortcut>
                      </CommandItem>
                      <CommandItem onSelect={() => setSearch("e: ")}>
                        <CalendarIcon strokeWidth={2.25} />
                        <span>Filter Events (e:)</span>
                        <CommandShortcut>e:</CommandShortcut>
                      </CommandItem>
                      <CommandItem onSelect={() => setSearch("n: ")}>
                        <FileText strokeWidth={2.25} />
                        <span>Filter Notes (n:)</span>
                        <CommandShortcut>n:</CommandShortcut>
                      </CommandItem>
                    </CommandGroup>
                    <CommandSeparator />
                  </>
                )}

                <CommandGroup heading="Actions">
                  <CommandItem onSelect={() => runCommand(() => openAddTask())}>
                    <PlusIcon strokeWidth={2.25} />
                    <span>New Task</span>
                    <CommandShortcut>N</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    keywords={["win", "accomplishment", "done", "completed"]}
                    onSelect={() => {
                      setIsLogWinMode(true);
                      setSearch("");
                    }}
                  >
                    <Award strokeWidth={2.25} />
                    <span>Log a Win</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => openAddHabit())}
                  >
                    <PlusIcon strokeWidth={2.25} />
                    <span>New Habit</span>
                    <CommandShortcut>H</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => openCreateEvent())}
                  >
                    <CalendarPlus strokeWidth={2.25} />
                    <span>New Event</span>
                    <CommandShortcut>E</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => openCreateProject())}
                  >
                    <FolderPlus strokeWidth={2.25} />
                    <span>New Project</span>
                    <CommandShortcut>P</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    keywords={[
                      "daily note",
                      "today",
                      "journal",
                      "reflection",
                      "notes",
                    ]}
                    onSelect={() =>
                      runCommand(() => {
                        const today = format(new Date(), "yyyy-MM-dd");
                        router.push(
                          `/notes?path=${encodeURIComponent(dailyNotePath(today))}`,
                        );
                      })
                    }
                  >
                    <BookOpen strokeWidth={2.25} />
                    <span>Open Today&apos;s Daily Note</span>
                  </CommandItem>
                  <CommandItem
                    keywords={["note", "create note", "markdown", "vault"]}
                    onSelect={() =>
                      runCommand(() => void handleCreateNewNote())
                    }
                  >
                    <FileText strokeWidth={2.25} />
                    <span>New Note</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => toggleQuietChrome())}
                  >
                    <SlidersHorizontal strokeWidth={2.25} />
                    <span>Toggle Quiet Chrome</span>
                    <CommandShortcut>[</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    keywords={[
                      "close the day",
                      "day cut",
                      "kire",
                      "rollover",
                      "overdue",
                      "triage",
                      "shutdown",
                    ]}
                    onSelect={() => runCommand(() => setDayCutOpen(true))}
                  >
                    <Scissors strokeWidth={2.25} />
                    <span>Close the Day</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => setArchivedProjectsOpen(true))
                    }
                  >
                    <ArchiveRestore strokeWidth={2.25} />
                    <span>Archived Projects</span>
                    <CommandShortcut>A</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => openCompletedSheet())}
                  >
                    <CheckCircle2 strokeWidth={2.25} />
                    <span>Show Completed Tasks</span>
                    <CommandShortcut>C</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    keywords={["copy", "markdown", "today", "plan", "export"]}
                    onSelect={() =>
                      runCommand(() => {
                        void copyTodayAsMarkdown(tasks).then((copied) => {
                          if (copied) {
                            notify.success("Copied today's plan as Markdown");
                          } else {
                            notify.error("Could not copy to clipboard");
                          }
                        });
                      })
                    }
                  >
                    <ClipboardCopy strokeWidth={2.25} />
                    <span>Copy Today as Markdown</span>
                  </CommandItem>
                  <CommandItem
                    keywords={["tutorial", "help", "learn", "guide"]}
                    onSelect={() => runCommand(() => void addMeetKagelin())}
                  >
                    <GraduationCap strokeWidth={2.25} />
                    <span>Add Meet Kagelin Project</span>
                  </CommandItem>
                  {user && !isGuestMode && (
                    <CommandItem
                      onSelect={() =>
                        runCommand(() => {
                          queryClient.invalidateQueries();
                          notify.success("Syncing...");
                        })
                      }
                    >
                      <RefreshCw strokeWidth={2.25} />
                      <span>Sync Now</span>
                    </CommandItem>
                  )}
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => {
                        if (isPiPActive) closePiP();
                        else openPiP();
                      })
                    }
                  >
                    <Monitor strokeWidth={2.25} />
                    <span>
                      {isPiPActive ? "Close PiP Window" : "Open PiP Window"}
                    </span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => toggleSidebar())}
                  >
                    <Columns strokeWidth={2.25} />
                    <span>Toggle Sidebar</span>
                    <CommandShortcut>{formatModChord("B")}</CommandShortcut>
                  </CommandItem>
                </CommandGroup>

                {open && (
                  <CommandSearchResults
                    search={search}
                    runCommand={runCommand}
                    setSelectedTaskId={setSelectedTaskId}
                    openEditHabit={openEditHabit}
                    setDate={setDate}
                  />
                )}

                <CommandSeparator />

                <CommandGroup heading="Focus Sessions">
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => router.push("/focus?duration=25"))
                    }
                  >
                    <Clock strokeWidth={2.25} />
                    <span>Pomodoro (25m)</span>
                    <CommandShortcut>F</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => router.push("/focus?duration=50"))
                    }
                  >
                    <Clock strokeWidth={2.25} />
                    <span>Deep Work (50m)</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => router.push("/focus"))}
                  >
                    <Clock strokeWidth={2.25} />
                    <span>Focus Session</span>
                    <CommandShortcut>6</CommandShortcut>
                  </CommandItem>
                </CommandGroup>

                <CommandSeparator />

                <CommandGroup heading="View Options">
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => {
                        setSortBy("date");
                        router.push("/");
                      })
                    }
                  >
                    <ListFilter strokeWidth={2.25} />
                    <span>Sort by Date</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => {
                        setSortBy("priority");
                        router.push("/");
                      })
                    }
                  >
                    <ListFilter strokeWidth={2.25} />
                    <span>Sort by Priority</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => {
                        setGroupBy("project");
                        router.push("/");
                      })
                    }
                  >
                    <Layers strokeWidth={2.25} />
                    <span>Group by Project</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => {
                        setGroupBy("none");
                        router.push("/");
                      })
                    }
                  >
                    <Layers strokeWidth={2.25} />
                    <span>Ungroup Tasks</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() =>
                        setTheme(resolvedTheme === "light" ? "dark" : "light"),
                      )
                    }
                  >
                    {resolvedTheme === "light" ? (
                      <MoonIcon strokeWidth={2.25} />
                    ) : (
                      <SunIcon strokeWidth={2.25} />
                    )}
                    <span>Toggle Dark Mode</span>
                    <CommandShortcut>T</CommandShortcut>
                  </CommandItem>
                </CommandGroup>

                <CommandSeparator />

                <CommandGroup heading="Navigation">
                  <CommandItem
                    onSelect={() => runCommand(() => router.push("/"))}
                  >
                    <HomeIcon strokeWidth={2.25} />
                    <span>Home</span>
                    <CommandShortcut>1</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => router.push("/habits"))}
                  >
                    <Layers strokeWidth={2.25} />
                    <span>Habits</span>
                    <CommandShortcut>2</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => router.push("/calendar"))}
                  >
                    <CalendarIcon strokeWidth={2.25} />
                    <span>Calendar</span>
                    <CommandShortcut>3</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    keywords={["notes", "vault", "journal", "markdown"]}
                    onSelect={() => runCommand(() => router.push("/notes"))}
                  >
                    <FileText strokeWidth={2.25} />
                    <span>Go to Notes</span>
                    <CommandShortcut>4</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    onSelect={() => runCommand(() => router.push("/stats"))}
                  >
                    <LayoutGridIcon strokeWidth={2.25} />
                    <span>Statistics</span>
                    <CommandShortcut>5</CommandShortcut>
                  </CommandItem>
                </CommandGroup>

                <CommandSeparator />

                <CommandGroup heading="Account">
                  <CommandItem
                    keywords={[
                      "theme",
                      "density",
                      "compact",
                      "comfortable",
                      "appearance",
                    ]}
                    onSelect={() => runCommand(() => router.push("/settings"))}
                  >
                    <SettingsIcon strokeWidth={2.25} />
                    <span>Settings</span>
                    <CommandShortcut>7</CommandShortcut>
                  </CommandItem>
                  <CommandItem
                    keywords={[
                      "interface",
                      "display",
                      "today limit",
                      "daily brief",
                      "time format",
                      "12h",
                      "24h",
                      "haptics",
                      "swipe",
                      "shortcut tips",
                    ]}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(
                          buildSettingsSectionHref("interface", Date.now()),
                        ),
                      )
                    }
                  >
                    <SlidersHorizontal strokeWidth={2.25} />
                    <span>Settings: Interface &amp; Display</span>
                  </CommandItem>
                  <CommandItem
                    keywords={[
                      "notifications",
                      "alerts",
                      "push",
                      "digest",
                      "quiet hours",
                      "reminders",
                      "nudge",
                    ]}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(
                          buildSettingsSectionHref("notifications", Date.now()),
                        ),
                      )
                    }
                  >
                    <SettingsIcon strokeWidth={2.25} />
                    <span>Settings: Notifications &amp; Alerts</span>
                  </CommandItem>
                  <CommandItem
                    keywords={[
                      "goals",
                      "target",
                      "rings",
                      "focus hours",
                      "daily tasks",
                    ]}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(
                          buildSettingsSectionHref("goals", Date.now()),
                        ),
                      )
                    }
                  >
                    <SettingsIcon strokeWidth={2.25} />
                    <span>Settings: Goals &amp; Target Rings</span>
                  </CommandItem>
                  <CommandItem
                    keywords={[
                      "system",
                      "privacy",
                      "pwa",
                      "install",
                      "telemetry",
                      "diagnostics",
                      "logs",
                    ]}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(
                          buildSettingsSectionHref("system", Date.now()),
                        ),
                      )
                    }
                  >
                    <SettingsIcon strokeWidth={2.25} />
                    <span>Settings: System, Privacy &amp; PWA</span>
                  </CommandItem>
                  {!isGuestMode && (
                    <CommandItem
                      keywords={[
                        "profile",
                        "identity",
                        "name",
                        "email",
                        "avatar",
                        "account",
                      ]}
                      onSelect={() =>
                        runCommand(() =>
                          router.push(
                            buildSettingsSectionHref("profile", Date.now()),
                          ),
                        )
                      }
                    >
                      <SettingsIcon strokeWidth={2.25} />
                      <span>Settings: Profile &amp; Identity</span>
                    </CommandItem>
                  )}
                  {!isGuestMode && (
                    <CommandItem
                      keywords={[
                        "security",
                        "encryption",
                        "password",
                        "recovery",
                        "keys",
                        "rotate",
                        "passphrase",
                        "e2e",
                      ]}
                      onSelect={() =>
                        runCommand(() =>
                          router.push(
                            buildSettingsSectionHref("security", Date.now()),
                          ),
                        )
                      }
                    >
                      <SettingsIcon strokeWidth={2.25} />
                      <span>Settings: Security &amp; Encryption</span>
                    </CommandItem>
                  )}
                  <CommandItem
                    keywords={[
                      "backup",
                      "webdav",
                      "export",
                      "import",
                      "migration",
                      "snapshot",
                      "zip",
                      "restore",
                    ]}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(
                          buildSettingsSectionHref("backup", Date.now()),
                        ),
                      )
                    }
                  >
                    <SettingsIcon strokeWidth={2.25} />
                    <span>Settings: Backup &amp; Data</span>
                  </CommandItem>
                  <CommandItem
                    keywords={["danger", "delete", "clear", "reset demo"]}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(
                          buildSettingsSectionHref("danger", Date.now()),
                        ),
                      )
                    }
                  >
                    <Trash2 strokeWidth={2.25} />
                    <span>Settings: Danger Zone</span>
                  </CommandItem>
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => setShortcutsHelpOpen(true))
                    }
                  >
                    <Keyboard strokeWidth={2.25} />
                    <span>Keyboard Shortcuts</span>
                    <CommandShortcut>?</CommandShortcut>
                  </CommandItem>
                  {user && (
                    <CommandItem
                      onSelect={() =>
                        runCommand(() => {
                          navigator.clipboard.writeText(user.id);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 2000);
                        })
                      }
                    >
                      {copied ? (
                        <Check
                          className="text-emerald-700 dark:text-emerald-400"
                          strokeWidth={2.25}
                        />
                      ) : (
                        <Copy strokeWidth={2.25} />
                      )}
                      <span>Copy My User ID</span>
                    </CommandItem>
                  )}
                  <CommandItem
                    onSelect={() =>
                      runCommand(() => setShowSignOutConfirm(true))
                    }
                    className="sumi-red-action"
                  >
                    <LogOut strokeWidth={2.25} />
                    <span>Sign Out</span>
                  </CommandItem>
                </CommandGroup>

                {showFallbackCreate && (
                  <CommandGroup>
                    <CommandItem
                      forceMount
                      value={`fallback-create-${trimmedSearch}`}
                      onSelect={() =>
                        handleCreateQuickTask(trimmedSearch, false)
                      }
                    >
                      <PlusIcon strokeWidth={2.25} />
                      <span>Create task: &ldquo;{trimmedSearch}&rdquo;</span>
                    </CommandItem>
                  </CommandGroup>
                )}
              </>
            )}
          </CommandList>
          <div className="hidden sm:flex h-8 items-center justify-between border-t border-border/80 bg-sidebar px-3 text-[11px] leading-none font-mono text-muted-foreground">
            <span>
              {actionTargetTask
                ? "↑↓ Select · ↵ Run action · Esc Back"
                : captureMode === "event"
                  ? "↵ Create event · ⌘/Ctrl+↵ Add another · Esc Close"
                  : captureMode === "habit"
                    ? "↵ Create habit · ⌘/Ctrl+↵ Add another · Esc Close"
                    : captureMode === "note"
                      ? "↵ Create note · ⌘/Ctrl+↵ Add another · Esc Close"
                      : captureMode === "task"
                        ? stagedBulkPaste
                          ? `↵ Create ${stagedBulkPaste.items.length} tasks · Esc Discard`
                          : "↵ Create · ⌘/Ctrl+↵ Add another · Esc Close"
                        : selectedValue.startsWith("task-")
                          ? "↑↓ Navigate · ↵ Open · → Actions · > Task · >e Event · >h Habit · >n Note"
                          : "↑↓ Navigate · ↵ Open · > Task · >e Event · >h Habit · >n Note"}
            </span>
          </div>
        </div>
      </CommandDialog>

      <SignOutConfirmation
        isOpen={showSignOutConfirm}
        onClose={() => setShowSignOutConfirm(false)}
        onConfirm={(options) => {
          void signOut(options);
          setShowSignOutConfirm(false);
        }}
      />

      <DayCutDialog open={dayCutOpen} onOpenChange={setDayCutOpen} />
    </>
  );
}

function TokenPreviewChip({
  token,
  variant,
  onDismiss,
}: {
  token: ParsedTaskDraft["tokens"][number];
  variant: "bulk" | "quick";
  onDismiss: (key: string) => void;
}) {
  const isUnmatchedProject =
    token.kind === "project" && token.projectId === null;
  const isLink = token.kind === "link";
  const isBulk = variant === "bulk";

  return (
    <span
      data-testid={
        isLink
          ? isBulk
            ? "command-bulk-chip-link"
            : "command-quick-chip-link"
          : undefined
      }
      className={
        isUnmatchedProject
          ? isBulk
            ? "shrink-0 font-mono text-[11px] bg-muted border border-dashed border-border rounded px-1.5 py-0.5 text-muted-foreground"
            : "font-mono text-[11px] bg-muted border border-dashed border-border rounded px-1.5 py-0.5 text-muted-foreground"
          : isBulk
            ? "shrink-0 inline-flex items-center gap-1 font-mono text-[11px] bg-secondary border border-border rounded px-1.5 py-0.5 text-foreground"
            : "inline-flex items-center gap-1 font-mono text-[11px] bg-secondary border border-border rounded px-1.5 py-0.5"
      }
    >
      {isLink && (
        <Link2
          className="h-3 w-3 shrink-0 text-brand-text"
          strokeWidth={2.25}
        />
      )}
      <span
        className={
          isLink
            ? isBulk
              ? "max-w-40 truncate"
              : "max-w-50 truncate"
            : undefined
        }
      >
        {isUnmatchedProject ? `${token.label} — stays in title` : token.label}
      </span>
      {isLink && (
        <button
          type="button"
          aria-label={`Ignore detected link ${token.label}`}
          data-testid={
            isBulk
              ? "command-bulk-chip-dismiss-link"
              : "command-quick-chip-dismiss-link"
          }
          onPointerDown={
            isBulk
              ? undefined
              : (e) => {
                  e.stopPropagation();
                }
          }
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDismiss(token.key);
          }}
          className="hover:text-muted-foreground transition-colors rounded cursor-pointer"
        >
          <X className="h-3 w-3" strokeWidth={2.25} />
        </button>
      )}
    </span>
  );
}
