"use client";

import { useRef, useState } from "react";
import { addDays, isSameDay, parseISO } from "date-fns";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useBackNavigation } from "@/lib/hooks/useBackNavigation";
import { useIsDrawer } from "@/components/ui/responsive-dialog";
import { DateTimeWizardSubView } from "@/components/ui/date-time-wizard";
import { buildDayCutUpdate, buildSwipeDeferUpdate } from "@/lib/utils/day-cut";
import { DAY_PART_LABELS, DAY_PARTS } from "@/lib/utils/day-part";
import { useStartTaskFocus } from "@/lib/hooks/useStartTaskFocus";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useSubtasks } from "@/lib/hooks/useSubtasks";
import { useCreateTasks } from "@/lib/hooks/useTaskMutations";
import { useCreateProject } from "@/lib/hooks/useProjectMutations";
import { notify } from "@/lib/notify";
import {
  CHECKLIST_PASTE_MAX_ITEMS,
  formatChecklistPasteToast,
  parseChecklistPaste,
} from "@/lib/utils/checklist-paste";
import { CollapsibleReveal } from "@/components/ui/collapsible-reveal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Calendar,
  CalendarClock,
  ChevronDown,
  Clock,
  Folder,
  Inbox,
  Link2,
  ListTodo,
  Play,
  Plus,
  Repeat,
  Save,
  Send,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { IconCell } from "@/components/ui/IconCell";
import SubtaskList from "./SubtaskList";
import { TaskDatePicker } from "./shared/TaskDatePicker";
import { PriorityGlyph } from "./PriorityGlyph";
import { TaskNotesRow, type TaskNotesRowHandle } from "./shared/TaskNotesRow";
import { PostponeTally } from "./shared/PostponeTally";
import RecurrencePicker from "./TaskSheet/RecurrencePicker";
import { TaskReminderField } from "./shared/TaskReminderField";
import { ReadableText } from "@/components/encryption/ReadableText";
import { isUnreadable } from "@/lib/crypto/unreadable";
import type { DayPart } from "@/lib/types/task";
import { TASK_TITLE_CREATE_ID, TASK_TITLE_EDIT_ID } from "./task-utils";
import { useTaskEditorContext } from "./TaskEditorProvider";
import { getBackspaceDismissKey } from "@/lib/utils/nlp-shared";
import type { TaskNlpToken } from "@/lib/utils/nlp-task";

export interface TaskViewProps {
  layout?: "sheet" | "panel";
}

export function TaskView({ layout = "sheet" }: TaskViewProps = {}) {
  const {
    mode,
    task: initialTask,
    content,
    setContent,
    description,
    setDescription,
    dueDate,
    setDueDate,
    doDate,
    setDoDate,
    isEvening,
    setIsEvening,
    dayPart: editorDayPart,
    setDayPart: editorSetDayPart,
    priority,
    setPriority,
    recurrence,
    setRecurrence,
    reminderDays,
    setReminderDays,
    selectedProjectId,
    setSelectedProjectId,
    datePickerOpen,
    setDatePickerOpen,
    doDatePickerOpen,
    setDoDatePickerOpen,
    showSubtasks,
    setShowSubtasks,
    draftSubtasks,
    setDraftSubtasks,
    pendingStep,
    setPendingStep,
    inboxProjectId,
    projects,
    isMobile,
    hasContent,
    isPending,
    onSubmit,
    onDeleteRequest: onDelete,
    onKeyDown,
    errors,
    autoFocusTitle,
    nlpDraft,
    dismissToken,
  } = useTaskEditorContext();

  const { trigger } = useHaptic();
  const startFocus = useStartTaskFocus();
  const createProject = useCreateProject();
  const isDrawer = useIsDrawer();
  const activeDrawerPicker = isDrawer
    ? doDatePickerOpen
      ? "do"
      : datePickerOpen
        ? "due"
        : null
    : null;
  const closeDrawerPicker = () => {
    setDoDatePickerOpen(false);
    setDatePickerOpen(false);
  };
  useBackNavigation(activeDrawerPicker !== null, closeDrawerPicker);
  const createManyTasks = useCreateTasks();
  const dayPart =
    editorDayPart !== undefined ? editorDayPart : isEvening ? "evening" : null;
  const setDayPart =
    editorSetDayPart ??
    ((value: DayPart | null) => setIsEvening(value === "evening"));

  const [priorityOpen, setPriorityOpen] = useState(false);
  const isFinePointer = useMediaQuery("(pointer: fine)");
  const notesRowRef = useRef<TaskNotesRowHandle>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const handleCreateProjectFromToken = async (token: TaskNlpToken) => {
    if (!token.rawName) return;
    try {
      const created = await createProject.mutateAsync({
        name: token.rawName,
        color: "#D0BCFF",
      });
      setSelectedProjectId(created.id);
      const trimmedContent = content.trim();
      const before = trimmedContent.slice(0, token.start);
      const after = trimmedContent.slice(token.end);
      setContent((before + after).replace(/\s+/g, " ").trim());
    } catch {
      // Mutation error toast is surfaced by useCreateProject's onError handler.
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && mode === "create" && nlpDraft) {
      const key = getBackspaceDismissKey(
        nlpDraft.tokens,
        e.currentTarget.selectionStart,
        e.currentTarget.selectionEnd,
      );
      if (key) {
        e.preventDefault();
        dismissToken(key);
        return;
      }
    }

    if (e.key === "Enter") {
      e.preventDefault();
      // Stop Enter from bubbling to the container which also listens for Cmd+Enter
      e.stopPropagation();

      if (e.shiftKey && mode === "create") {
        if (!hasContent || isPending) return;
        onSubmit({ keepOpen: true });
        setTimeout(() => {
          titleInputRef.current?.focus();
        }, 0);
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        onSubmit();
        return;
      }

      if (!e.shiftKey && !e.altKey) {
        onSubmit();
      }
      return;
    }

    onKeyDown(e);
  };

  const handleTitlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData?.getData("text");
    if (!text || !/[\r\n]/.test(text)) return;

    e.preventDefault();

    const isTitleEmpty = !content.trim();
    const parsed = parseChecklistPaste(
      text,
      isTitleEmpty ? CHECKLIST_PASTE_MAX_ITEMS + 1 : CHECKLIST_PASTE_MAX_ITEMS,
    );

    if (parsed.items.length >= 2 && parsed.hasListMarkers) {
      const stepsToAdd = isTitleEmpty ? parsed.items.slice(1) : parsed.items;
      if (isTitleEmpty) {
        setContent(parsed.items[0]);
      }

      if (mode === "create") {
        setDraftSubtasks([...draftSubtasks, ...stepsToAdd]);
      } else if (initialTask) {
        const projectId =
          selectedProjectId === "inbox"
            ? undefined
            : selectedProjectId || undefined;
        createManyTasks.mutate(
          stepsToAdd.map((stepContent) => ({
            content: stepContent,
            project_id: projectId,
            parent_id: initialTask.id,
            priority: 4,
          })),
        );
      }

      setShowSubtasks(true);
      notify(formatChecklistPasteToast(stepsToAdd.length, parsed.truncated));
      return;
    }

    const sanitized = text.replace(/[\r\n]+/g, " ");
    const input = e.currentTarget;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    const nextValue =
      input.value.slice(0, start) + sanitized + input.value.slice(end);
    setContent(nextValue);
  };

  const { data: editSubtasks = [] } = useSubtasks(
    mode === "edit" && initialTask ? initialTask.id : undefined,
  );
  const doneSubtaskCount =
    mode === "edit" ? editSubtasks.filter((s) => s.is_completed).length : 0;
  const totalSubtaskCount =
    mode === "create" ? draftSubtasks.length : editSubtasks.length;

  const contentId =
    mode === "create" ? TASK_TITLE_CREATE_ID : TASK_TITLE_EDIT_ID;
  const contentErrorId =
    mode === "create" ? "task-content-error" : "task-content-edit-error";
  const createDatePickerPositioning =
    mode === "create"
      ? { side: "right" as const, align: "center" as const, sideOffset: 15 }
      : {};

  const taskIdBadge =
    mode === "create"
      ? "TASK-NEW"
      : initialTask?.id
        ? (() => {
            const raw = initialTask.id
              .replace(/^task-/i, "")
              .replace(/-/g, "")
              .toUpperCase();
            return `TASK-${raw.slice(0, 4)}`;
          })()
        : "TASK-102";

  type TemporalPreset = "today" | "evening" | "tomorrow";
  const showMobileTemporalPresets = layout === "sheet" && isMobile;

  const now = new Date();
  const tomorrow = addDays(now, 1);
  const activeTemporalPreset: TemporalPreset | null = !doDate
    ? null
    : isEvening
      ? isSameDay(doDate, now) || isSameDay(doDate, tomorrow)
        ? "evening"
        : null
      : isSameDay(doDate, now)
        ? "today"
        : isSameDay(doDate, tomorrow)
          ? "tomorrow"
          : null;

  const handleTemporalPreset = (preset: TemporalPreset) => {
    trigger("tick");
    if (activeTemporalPreset === preset) {
      setDoDate(undefined);
      setIsEvening(false);
      return;
    }

    const currentNow = new Date();
    if (preset === "today") {
      const { do_date } = buildDayCutUpdate("today", currentNow);
      setDoDate(do_date ? parseISO(do_date) : undefined);
      setDayPart(null);
      return;
    }

    if (preset === "evening") {
      const { do_date, day_part } = buildSwipeDeferUpdate(
        "defer_evening",
        null,
        currentNow,
      );
      setDoDate(parseISO(do_date));
      setDayPart(day_part);
      return;
    }

    const hasExplicitTime = Boolean(
      doDate &&
      (doDate.getHours() !== 0 ||
        doDate.getMinutes() !== 0 ||
        doDate.getSeconds() !== 0 ||
        doDate.getMilliseconds() !== 0),
    );
    const { do_date, day_part } = buildSwipeDeferUpdate(
      "defer_tomorrow",
      hasExplicitTime && doDate ? doDate.toISOString() : null,
      currentNow,
    );
    setDoDate(parseISO(do_date));
    setDayPart(day_part);
  };

  if (activeDrawerPicker !== null) {
    const isDo = activeDrawerPicker === "do";
    return (
      <DateTimeWizardSubView
        headerLabel={isDo ? "Do Date" : "Due Date"}
        backAriaLabel="Back to task form"
        onBack={closeDrawerPicker}
        className={cn(
          "w-full max-w-full overflow-hidden",
          layout === "sheet" ? "flex-1 min-h-0" : "h-full",
        )}
        title={isDo ? "Set Do Date" : "Set Due Date"}
        description={
          isDo
            ? "Operational schedule (when to work on it)"
            : "Deadline (external commitment)"
        }
        date={isDo ? doDate : dueDate}
        setDate={isDo ? setDoDate : setDueDate}
        onClose={closeDrawerPicker}
        showTime={true}
        allowPastDates={false}
        onEveningSelect={isDo ? () => setIsEvening(true) : undefined}
        allowClear={true}
      />
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col w-full max-w-full overflow-hidden bg-card text-card-foreground",
        layout === "sheet" ? "flex-1 min-h-0" : "h-full",
      )}
    >
      {/* Title Input — unboxed native input, border-b (FORM_PATTERNS.md lines 35-39) */}
      <div className="px-4 pt-4 pb-2 shrink-0">
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <span
            data-testid="task-header-badge"
            className="text-[10px] sm:text-xs font-mono uppercase text-brand-text tracking-wider font-semibold"
          >
            {taskIdBadge}
          </span>
          {mode === "edit" && initialTask && (
            <PostponeTally
              count={initialTask.postpone_count}
              originalDoDate={initialTask.original_do_date}
            />
          )}
        </div>
        <input
          type="text"
          ref={titleInputRef}
          id={contentId}
          placeholder="What needs to be done?"
          aria-label="Task content"
          value={content}
          onChange={(e) => setContent(e.target.value.replace(/[\r\n]+/g, " "))}
          onKeyDown={handleTitleKeyDown}
          onPaste={handleTitlePaste}
          autoFocus={
            autoFocusTitle !== undefined ? autoFocusTitle : isFinePointer
          }
          className={cn(
            "w-full text-xl font-semibold tracking-tight bg-transparent border-b border-border pb-2 pt-0.5 outline-none placeholder:text-muted-foreground text-foreground",
            layout === "sheet" && "sm:pr-12",
            errors?.content && "placeholder:text-destructive/60",
          )}
          aria-invalid={!!errors?.content}
          aria-describedby={errors?.content ? contentErrorId : undefined}
        />
        {errors?.content && (
          <p id={contentErrorId} className="text-xs text-destructive mt-1">
            {errors.content.message}
          </p>
        )}
        {mode === "create" && nlpDraft && nlpDraft.tokens.length > 0 && (
          <div
            data-testid="task-nlp-chip-strip"
            className="mt-2 flex flex-wrap items-center gap-1.5"
          >
            {nlpDraft.tokens.map((token) => {
              const isDate = token.kind === "date";
              const isUnmatchedProject =
                token.kind === "project" && token.projectId === null;
              const chipTestId = isDate
                ? "task-nlp-chip"
                : `task-nlp-chip-${token.kind}`;
              const dismissTestId = isDate
                ? "task-nlp-chip-dismiss"
                : `task-nlp-chip-dismiss-${token.kind}`;
              const dismissAriaLabel = isDate
                ? "Ignore detected date"
                : `Ignore detected ${token.kind} ${token.label}`;

              return (
                <span
                  key={token.key}
                  data-testid={chipTestId}
                  className={cn(
                    "bg-muted border border-border rounded-md px-2 py-1 type-ui text-foreground inline-flex items-center gap-1.5 shadow-none",
                    isUnmatchedProject && "border-dashed text-muted-foreground",
                  )}
                >
                  {token.kind === "link" && (
                    <Link2
                      className="h-3.5 w-3.5 text-brand-text shrink-0"
                      strokeWidth={2.25}
                    />
                  )}
                  {token.kind === "date" && (
                    <Calendar
                      className="h-3.5 w-3.5 text-brand-text shrink-0"
                      strokeWidth={2.25}
                    />
                  )}
                  {token.kind === "project" && (
                    <Folder
                      className="h-3.5 w-3.5 text-brand-text shrink-0"
                      strokeWidth={2.25}
                    />
                  )}
                  {token.kind === "label" && (
                    <Tag
                      className="h-3.5 w-3.5 text-brand-text shrink-0"
                      strokeWidth={2.25}
                    />
                  )}
                  {token.kind === "duration" && (
                    <Clock
                      className="h-3.5 w-3.5 text-brand-text shrink-0"
                      strokeWidth={2.25}
                    />
                  )}
                  {token.kind === "recurrence" && (
                    <Repeat
                      className="h-3.5 w-3.5 text-brand-text shrink-0"
                      strokeWidth={2.25}
                    />
                  )}
                  {token.kind === "priority" && token.priority && (
                    <PriorityGlyph level={token.priority} />
                  )}
                  <span
                    className={
                      token.kind === "link"
                        ? "max-w-[220px] truncate"
                        : undefined
                    }
                  >
                    {token.label}
                  </span>
                  {isUnmatchedProject && token.rawName && (
                    <button
                      type="button"
                      disabled={createProject.isPending}
                      onClick={() => void handleCreateProjectFromToken(token)}
                      className="ml-0.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium bg-accent text-brand-text border border-border hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" strokeWidth={2.25} />
                      <span>Create #{token.rawName}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={dismissAriaLabel}
                    data-testid={dismissTestId}
                    onClick={() => dismissToken(token.key)}
                    className="relative before:absolute before:-inset-1.5 hover:text-muted-foreground transition-colors p-0.5 rounded cursor-pointer"
                  >
                    <X className="h-3 w-3" strokeWidth={2.25} />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Property Strip — Balanced Grid (Row 1: Dates, Row 2: Priority & Cadence, Row 3: Day Part) */}
      <div className="px-3 sm:px-4 py-1.5 flex items-start gap-2 sm:gap-2.5 shrink-0">
        <div className="w-5 shrink-0 flex items-center justify-center text-muted-foreground pt-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2.25} />
        </div>
        <div
          data-testid="property-strip"
          className="py-0.5 px-0.5 flex flex-col gap-1.5 min-w-0 flex-1"
        >
          {/* Row 1: Dates & Notification Schedule (Do Date, Due Date, Alerts) */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <TaskDatePicker
              date={doDate}
              setDate={setDoDate}
              isMobile={isMobile}
              open={doDatePickerOpen}
              onOpenChange={setDoDatePickerOpen}
              variant="chip"
              title="Do Date"
              description="Operational schedule (when to work on it)"
              icon={CalendarClock}
              {...createDatePickerPositioning}
              error={!!errors?.do_date}
              onEveningSelect={() => setIsEvening(true)}
              isCompleted={initialTask?.is_completed}
              inlineInDrawer
            />

            <TaskDatePicker
              date={dueDate}
              setDate={setDueDate}
              isMobile={isMobile}
              open={datePickerOpen}
              onOpenChange={setDatePickerOpen}
              variant="chip"
              title="Due Date"
              description="Deadline (external commitment)"
              icon={Calendar}
              {...createDatePickerPositioning}
              error={!!errors?.due_date}
              isCompleted={initialTask?.is_completed}
              inlineInDrawer
            />

            {/* Notification / Reminder Days Chip */}
            <TaskReminderField
              reminderDays={reminderDays}
              onReminderDaysChange={setReminderDays}
              isMobile={isMobile}
            />
          </div>

          {/* Row 2: Priority & Cadence */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {/* Priority Chip */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                trigger("toggle");
                setPriorityOpen((prev) => !prev);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-medium px-2 sm:px-2.5 py-1 rounded-md border transition-seijaku-fast shrink-0 h-7 sm:h-8 shadow-none",
                priority !== 4
                  ? "bg-accent border-border-strong font-semibold text-brand-text"
                  : "bg-secondary hover:bg-accent border-border text-muted-foreground hover:text-foreground",
              )}
              aria-label={`Priority P${priority}`}
              title={`Priority P${priority}`}
            >
              <PriorityGlyph level={priority} />
              <span>
                <span className="hidden sm:inline">Priority: </span>P{priority}
              </span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 text-muted-foreground transition-transform",
                  priorityOpen && "rotate-180",
                )}
                strokeWidth={2.25}
              />
            </Button>

            {/* Repeat / Recurrence Chip */}
            <RecurrencePicker
              value={recurrence}
              onChange={setRecurrence}
              variant="chip"
              isMobile={isMobile}
            />
          </div>

          {/* Priority Inline Expansion (directly under Priority row) */}
          <CollapsibleReveal open={priorityOpen} className="w-full">
            <div className="space-y-1.5 pt-1.5 pb-2 my-1 pl-2.5 ml-1.5 sm:ml-2 border-l-2 border-brand/40 rounded-r-md">
              <div
                role="radiogroup"
                aria-label="Priority"
                data-testid="priority-segmented-toggle"
                className="flex items-center gap-1.5 flex-wrap"
              >
                {([1, 2, 3, 4] as const).map((p) => {
                  const active = priority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={`Priority P${p}`}
                      onClick={() => {
                        trigger("tick");
                        setPriority(p);
                        setPriorityOpen(false);
                      }}
                      className={cn(
                        "h-7 sm:h-8 px-2.5 rounded-md font-mono text-xs font-medium border transition-seijaku-fast cursor-pointer inline-flex items-center gap-1.5",
                        active
                          ? "bg-accent border-border-strong text-brand-text font-semibold"
                          : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground hover:bg-accent/60",
                      )}
                    >
                      <PriorityGlyph level={p} />
                      <span>P{p}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </CollapsibleReveal>

          {/* Row 3: Day Part */}
          <div
            role="group"
            aria-label="Day Part"
            className="flex items-center gap-1.5 flex-wrap"
          >
            {DAY_PARTS.map((part) => {
              const isSelected = dayPart === part;
              return (
                <button
                  key={part}
                  type="button"
                  aria-label={`Day Part: ${DAY_PART_LABELS[part]}`}
                  aria-pressed={isSelected}
                  onClick={() => {
                    trigger("tick");
                    setDayPart(isSelected ? null : part);
                  }}
                  className={cn(
                    "h-7 sm:h-8 px-2 sm:px-2.5 rounded-md text-xs font-medium border transition-seijaku-fast cursor-pointer",
                    isSelected
                      ? "bg-accent border-border-strong text-brand-text font-semibold"
                      : "bg-secondary/40 border-border text-muted-foreground hover:text-foreground hover:bg-accent/60",
                  )}
                >
                  {DAY_PART_LABELS[part]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {(errors?.due_date || errors?.do_date) && (
        <div className="px-4 text-[10px] font-bold text-destructive">
          {errors?.due_date?.message || errors?.do_date?.message}
        </div>
      )}

      {/* Main Body: Steps Checklist & Notes */}
      <div
        data-testid="task-sheet-body"
        className="flex-1 min-h-0 w-full px-4 py-2 space-y-1 overflow-y-auto scrollbar-thin"
      >
        {/* Row 1: Steps Checklist */}
        <div className="flex items-start gap-3 px-2 py-2 rounded-md hover:bg-accent transition-colors">
          <IconCell className="h-9 items-center pt-0 text-muted-foreground">
            <ListTodo className="h-4 w-4" strokeWidth={2.25} />
          </IconCell>
          <div className="flex-1 text-xs space-y-2">
            <button
              type="button"
              onClick={() => {
                trigger("toggle");
                setShowSubtasks(!showSubtasks);
              }}
              aria-label={`Steps (${doneSubtaskCount}/${totalSubtaskCount})`}
              className="flex items-center justify-between w-full min-h-9 py-1.5 text-left cursor-pointer select-none"
            >
              <span className="text-muted-foreground font-medium">
                Steps ({doneSubtaskCount}/{totalSubtaskCount})
              </span>
            </button>
            <CollapsibleReveal open={showSubtasks}>
              <div className="space-y-1.5 pt-1 my-1 pl-2.5 border-l-2 border-brand/40 rounded-r-md">
                <SubtaskList
                  taskId={
                    mode === "edit" && initialTask ? initialTask.id : undefined
                  }
                  projectId={
                    mode === "edit" && initialTask
                      ? initialTask.project_id || inboxProjectId
                      : inboxProjectId
                  }
                  draftSubtasks={draftSubtasks}
                  onDraftSubtasksChange={setDraftSubtasks}
                  pendingContent={pendingStep}
                  onPendingContentChange={setPendingStep}
                  onCollapse={() => {
                    setShowSubtasks(false);
                    titleInputRef.current?.focus();
                  }}
                  allowReorder
                />
              </div>
            </CollapsibleReveal>
          </div>
        </div>

        {/* Logical Ma spacer (FORM_PATTERNS.md line 80) */}
        <div className="h-1" />

        {/* Row 2: Notes Textarea */}
        <TaskNotesRow
          ref={notesRowRef}
          description={description}
          setDescription={setDescription}
          unreadable={
            mode === "edit" && initialTask
              ? isUnreadable(initialTask, "description")
              : false
          }
        />
      </div>

      {/* Mobile Thumb-Zone Temporal Preset Chips (pinned above footer) */}
      {showMobileTemporalPresets && (
        <div
          data-testid="mobile-temporal-presets"
          role="group"
          aria-label="Quick schedule Do Date"
          className="shrink-0 flex items-center gap-2 px-4 py-2 border-t border-border/80 bg-background w-full max-w-full"
        >
          {(
            [
              { id: "today", label: "Today", Icon: Sun },
              { id: "evening", label: "Evening", Icon: Sunset },
              { id: "tomorrow", label: "Tomorrow", Icon: Sunrise },
            ] as const
          ).map(({ id, label, Icon }) => {
            const isActive = activeTemporalPreset === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleTemporalPreset(id)}
                className={cn(
                  "relative flex-1 inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 sm:before:hidden",
                  isActive
                    ? "bg-accent border-border-strong text-brand-text font-semibold"
                    : "bg-secondary hover:bg-accent border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Anchored Footer — Project Selector on Left, Action CTAs on Right */}
      <div
        data-testid="task-sheet-footer"
        className="shrink-0 flex items-center justify-between gap-3 p-4 border-t border-border/80 pb-[calc(1rem+env(safe-area-inset-bottom))] bg-background w-full max-w-full"
      >
        {/* Project Selector anchored in footer */}
        <Select
          value={selectedProjectId || "inbox"}
          onValueChange={(v) => {
            trigger("toggle");
            setSelectedProjectId(v === "inbox" ? null : v);
          }}
        >
          <SelectTrigger
            onPointerDown={() => trigger("toggle")}
            className="flex items-center gap-2 bg-secondary hover:bg-accent border border-border rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors min-w-0 max-w-[180px] h-9 shadow-none text-foreground [&>svg]:opacity-100 [&>svg]:text-foreground"
          >
            <SelectValue placeholder="Inbox" />
          </SelectTrigger>
          <SelectContent
            className={cn(
              "w-(--radix-select-trigger-width) rounded-lg border-border/80 [&_[role=option]]:text-[13px] [&_[role=option]]:font-medium [&_[role=option]>span:last-child]:min-w-0",
              mode === "create" ? "shadow-sm" : "shadow-none",
            )}
          >
            <SelectItem value="inbox">
              <div className="flex items-center gap-2">
                <Inbox
                  strokeWidth={2.25}
                  className={mode === "create" ? "h-4 w-4" : "h-3.5 w-3.5"}
                />
                <span className="font-medium">Inbox</span>
              </div>
            </SelectItem>
            {projects
              ?.filter((p) => !p.is_inbox)
              .map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <div
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: project.color }}
                    />
                    <span className="truncate font-medium">
                      <ReadableText text={project.name} />
                    </span>
                  </div>
                </SelectItem>
              ))}
          </SelectContent>
        </Select>

        <div className="flex items-center gap-2 shrink-0">
          {mode === "create" && (
            <span className="type-micro font-mono text-muted-foreground hidden sm:inline">
              Shift+↵ add another
            </span>
          )}
          {mode === "edit" && initialTask && !initialTask.is_completed && (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={() => startFocus(initialTask.id)}
              aria-label="Start focus timer"
              title="Focus (f)"
              className="h-9 w-9 p-0 border border-border text-muted-foreground hover:text-brand-text"
            >
              <Play className="h-4 w-4 fill-current" strokeWidth={2.25} />
            </Button>
          )}
          {mode === "edit" && (
            <Button
              type="button"
              variant="destructive"
              size="icon"
              onClick={() => {
                trigger("thud");
                onDelete();
              }}
              aria-label="Delete task"
              title="Delete task"
              className="h-9 w-9 p-0 shadow-sm shadow-destructive/10"
            >
              <Trash2 className="h-4 w-4" strokeWidth={2.25} />
            </Button>
          )}

          <button
            type="button"
            onClick={() => {
              trigger("success");
              onSubmit();
            }}
            disabled={!hasContent || isPending}
            aria-label={mode === "create" ? "Create task" : "Save changes"}
            title={mode === "create" ? "Create task" : "Save changes"}
            className={cn(
              "h-9 w-9 p-0 rounded-lg bg-brand hover:bg-brand/90 text-brand-foreground shadow-sm shadow-brand/10 transition-colors flex items-center justify-center disabled:opacity-50",
            )}
          >
            {mode === "create" ? (
              <Send className="h-5 w-5" strokeWidth={2.25} />
            ) : (
              <Save
                className={cn("h-5 w-5", isPending && "opacity-50")}
                strokeWidth={2.25}
              />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
