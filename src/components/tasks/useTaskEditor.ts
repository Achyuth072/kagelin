"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreateTaskSchema, type CreateTaskInput } from "@/lib/schemas/task";
import type { RecurrenceRule } from "@/lib/utils/recurrence";
import {
  useCreateTask,
  useUpdateTask,
  useDeleteTask,
} from "@/lib/hooks/useTaskMutations";
import { useInboxProject } from "@/lib/hooks/useTasks";
import { useProjects } from "@/lib/hooks/useProjects";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { omitUntouchedUnreadable } from "@/lib/crypto/unreadable";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";
import { taskToFormValues, defaultTaskFormValues } from "./task-utils";
import { useTaskEditorDrafts } from "@/lib/store/taskEditorDrafts";
import { parseTaskInput } from "@/lib/utils/nlp-task";
import type { DayPart } from "@/lib/types/task";
import type {
  UseTaskEditorOptions,
  TaskEditorState,
  TaskFormValues,
} from "@/lib/types/task-view";

function toIsoString(
  date: Date | string | null | undefined,
): string | undefined {
  if (!date) return undefined;
  return date instanceof Date ? date.toISOString() : date;
}

function parseDateValue(value: unknown): Date | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value;
  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function useTaskEditor({
  task = null,
  open = true,
  onClose,
  autoFocusTitle,
  initialDate,
  initialContent,
}: UseTaskEditorOptions): TaskEditorState {
  const form = useForm<TaskFormValues>({
    resolver: zodResolver(CreateTaskSchema),
    mode: "onChange",
    defaultValues: task
      ? taskToFormValues(task)
      : defaultTaskFormValues({
          content: initialContent,
          dueDate: initialDate,
        }),
  });

  const {
    control,
    handleSubmit,
    setValue,
    reset,
    trigger: triggerValidation,
  } = form;

  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [doDatePickerOpen, setDoDatePickerOpen] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [draftSubtasks, setDraftSubtasks] = useState<string[]>([]);
  const [pendingStep, setPendingStep] = useState("");
  const [showSubtasks, setShowSubtasks] = useState(false);
  const [dismissedMatchText, setDismissedMatchText] = useState<string | null>(
    null,
  );
  const [hasManualDueDate, setHasManualDueDate] = useState<boolean>(
    Boolean(initialDate),
  );
  const [hasManualDoDate, setHasManualDoDate] = useState<boolean>(false);

  const content = useWatch({ control, name: "content" }) ?? "";
  const watchedDueDate = useWatch({ control, name: "due_date" });
  const dueDate = useMemo(
    () => parseDateValue(watchedDueDate),
    [watchedDueDate],
  );

  const watchedDoDate = useWatch({ control, name: "do_date" });
  const doDate = useMemo(() => parseDateValue(watchedDoDate), [watchedDoDate]);

  const priority = (useWatch({ control, name: "priority" }) ?? 4) as
    1 | 2 | 3 | 4;
  const recurrence = useWatch({
    control,
    name: "recurrence",
  }) as RecurrenceRule | null;
  const watchedReminderDays = useWatch({ control, name: "reminder_days" });
  const reminderDays = watchedReminderDays ?? 127;
  const selectedProjectId = useWatch({ control, name: "project_id" }) ?? null;
  const description = useWatch({ control, name: "description" }) || "";
  const watchedDayPart = useWatch({ control, name: "day_part" });
  const isEvening = useWatch({ control, name: "is_evening" }) ?? false;
  const dayPart: DayPart | null =
    watchedDayPart !== undefined
      ? watchedDayPart
      : isEvening
        ? "evening"
        : null;

  const createMutation = useCreateTask();
  const updateMutation = useUpdateTask();
  const deleteMutation = useDeleteTask();
  const { data: inboxProject } = useInboxProject();
  const { data: projects } = useProjects();
  const isMobile = useMediaQuery("(max-width: 640px)");
  const isFinePointer = useMediaQuery("(pointer: fine)");
  const { trigger: triggerHaptic } = useHaptic();

  const [prevOpen, setPrevOpen] = useState(open);
  const [prevTask, setPrevTask] = useState(task);

  if (open !== prevOpen || task !== prevTask) {
    setPrevOpen(open);
    setPrevTask(task);
    if (open) {
      setDraftSubtasks([]);
      setPendingStep("");
      setDismissedMatchText(null);
      setHasManualDueDate(Boolean(initialDate));
      setHasManualDoDate(false);
    }
  }

  const taskRef = useRef(task);
  useEffect(() => {
    taskRef.current = task;
  });

  // Bridge for view-tier crossings (spec story 20): when the viewport crosses
  // 1280px while inspecting, the docked editor unmounts and TaskSheet mounts a
  // fresh one. Snapshot the live (possibly dirty) form values at unmount so the
  // next editor mount for the same task hydrates from them instead of the
  // task's saved state. Pristine caches are a no-op (values match the task).
  const taskBaselineRef = useRef<{ id: string; json: string } | null>(null);
  useEffect(() => {
    const currentTask = taskRef.current;
    taskBaselineRef.current = currentTask
      ? {
          id: currentTask.id,
          json: JSON.stringify(taskToFormValues(currentTask)),
        }
      : null;
  });

  useEffect(() => {
    return () => {
      const currentTask = taskRef.current;
      const baseline = taskBaselineRef.current;
      if (!currentTask || !baseline || baseline.id !== currentTask.id) return;
      if (JSON.stringify(form.getValues()) === baseline.json) return;
      useTaskEditorDrafts
        .getState()
        .saveDraft(currentTask.id, { ...form.getValues() });
    };
  }, [form]);

  useEffect(() => {
    if (open) {
      setDismissedMatchText(null);
      setHasManualDueDate(Boolean(initialDate));
      setHasManualDoDate(false);
      if (task) {
        const draft = useTaskEditorDrafts.getState().popDraft(task.id);
        reset(draft ?? taskToFormValues(task));
        void triggerValidation();
      } else {
        reset(
          defaultTaskFormValues({
            content: initialContent,
            dueDate: initialDate,
          }),
        );
      }
    }
  }, [open, task, initialDate, initialContent, reset, triggerValidation]);

  const nlpMatch = useMemo(() => {
    if (task) return null;
    const trimmed = content.trim();
    if (trimmed.length < 3) return null;
    const match = parseTaskInput(trimmed);
    if (!match) return null;
    const isTargetManuallySet =
      match.field === "due_date"
        ? hasManualDueDate || Boolean(dueDate)
        : hasManualDoDate || Boolean(doDate);
    if (isTargetManuallySet) return null;
    if (dismissedMatchText && match.matchedText === dismissedMatchText) {
      return null;
    }
    return match;
  }, [
    task,
    content,
    dueDate,
    doDate,
    hasManualDueDate,
    hasManualDoDate,
    dismissedMatchText,
  ]);

  const onFormSubmit = useCallback(
    (data: CreateTaskInput, options?: { keepOpen?: boolean }) => {
      triggerHaptic("thud");

      const stepToFlush = pendingStep.trim();

      if (task) {
        updateMutation.mutate(
          omitUntouchedUnreadable(task, {
            ...data,
            id: task.id,
            due_date: toIsoString(data.due_date) ?? null,
            do_date: toIsoString(data.do_date) ?? null,
          }),
        );

        if (stepToFlush) {
          const targetProjectId =
            (data.project_id ?? task.project_id) ||
            inboxProject?.id ||
            undefined;
          createMutation.mutate({
            content: stepToFlush,
            project_id: targetProjectId,
            parent_id: task.id,
            priority: 4,
          });
          setPendingStep("");
        }
      } else {
        const finalContent = nlpMatch ? nlpMatch.cleanedTitle : data.content;
        const finalDueDate =
          nlpMatch?.field === "due_date" ? nlpMatch.date : data.due_date;
        const finalDoDate =
          nlpMatch?.field === "do_date" ? nlpMatch.date : data.do_date;

        const clientId = crypto.randomUUID();
        const resolvedDayPart =
          data.day_part !== undefined
            ? data.day_part
            : data.is_evening
              ? "evening"
              : null;
        const createInput = {
          content: finalContent,
          description: data.description,
          priority: data.priority,
          due_date: toIsoString(finalDueDate),
          do_date: toIsoString(finalDoDate),
          day_part: resolvedDayPart,
          is_evening: resolvedDayPart === "evening",
          project_id: data.project_id ?? undefined,
          parent_id: data.parent_id,
          recurrence: recurrence,
          reminder_days: data.reminder_days ?? 127,
          _clientId: clientId,
        };

        createMutation.mutate(createInput);

        const allSubtasks = stepToFlush
          ? [...draftSubtasks, stepToFlush]
          : draftSubtasks;

        if (allSubtasks.length > 0) {
          allSubtasks.forEach((sContent) => {
            createMutation.mutate({
              content: sContent,
              project_id: createInput.project_id || undefined,
              parent_id: clientId,
              priority: 4,
            });
          });
        }
        setDraftSubtasks([]);
        setPendingStep("");
        setDismissedMatchText(null);
        setHasManualDueDate(false);
        setHasManualDoDate(false);
      }
      if (options?.keepOpen) {
        reset(defaultTaskFormValues({}));
      } else {
        onClose?.();
      }
    },
    [
      task,
      nlpMatch,
      pendingStep,
      updateMutation,
      inboxProject?.id,
      triggerHaptic,
      createMutation,
      recurrence,
      draftSubtasks,
      reset,
      onClose,
    ],
  );

  const onSubmit = useCallback(
    (options?: { keepOpen?: boolean } | React.SyntheticEvent) => {
      const keepOpen =
        options && "keepOpen" in options ? Boolean(options.keepOpen) : false;
      void handleSubmit((data) => onFormSubmit(data, { keepOpen }))();
    },
    [handleSubmit, onFormSubmit],
  );

  const onDeleteRequest = useCallback(() => {
    if (!task) return;
    setShowDeleteDialog(true);
  }, [task]);

  const onConfirmDelete = useCallback(() => {
    if (!task) return;
    triggerHaptic("thud");
    setShowDeleteDialog(false);
    onClose?.();
    deleteMutation.mutate(task.id);
  }, [task, onClose, deleteMutation, triggerHaptic]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onSubmit();
      }
      if (e.key === "Escape") {
        onClose?.();
      }
    },
    [onSubmit, onClose],
  );

  const setContent = useCallback(
    (value: string) => setValue("content", value, { shouldValidate: true }),
    [setValue],
  );
  const setDescription = useCallback(
    (value: string) => setValue("description", value, { shouldValidate: true }),
    [setValue],
  );
  const setDueDate = useCallback(
    (value: Date | undefined) => {
      setHasManualDueDate(Boolean(value));
      setValue("due_date", value, { shouldValidate: true });
    },
    [setValue],
  );
  const setDoDate = useCallback(
    (value: Date | undefined) => {
      setHasManualDoDate(Boolean(value));
      setValue("do_date", value, { shouldValidate: true });
    },
    [setValue],
  );
  const setDayPart = useCallback(
    (value: DayPart | null) => {
      setValue("day_part", value, { shouldValidate: true });
      setValue("is_evening", value === "evening", { shouldValidate: true });
    },
    [setValue],
  );
  const setIsEvening = useCallback(
    (value: boolean) => {
      setValue("is_evening", value, { shouldValidate: true });
      setValue("day_part", value ? "evening" : null, { shouldValidate: true });
    },
    [setValue],
  );
  const setPriority = useCallback(
    (value: 1 | 2 | 3 | 4) =>
      setValue("priority", value, { shouldValidate: true }),
    [setValue],
  );
  const setRecurrence = useCallback(
    (value: RecurrenceRule | null) =>
      setValue("recurrence", value, { shouldValidate: true }),
    [setValue],
  );
  const setReminderDays = useCallback(
    (value: number) =>
      setValue("reminder_days", value, { shouldValidate: true }),
    [setValue],
  );
  const setSelectedProjectId = useCallback(
    (value: string | null) =>
      setValue("project_id", value, { shouldValidate: true }),
    [setValue],
  );

  const isPending = createMutation.isPending || updateMutation.isPending;
  const hasContent = form.formState.isValid;

  const deleteTitle = "Delete Task";
  const deleteDescription = `Are you sure you want to delete "${task?.content ?? UNREADABLE_LABEL}"? This action cannot be undone.`;

  return {
    task,
    mode: task ? "edit" : "create",
    form,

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
    dayPart,
    setDayPart,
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

    inboxProjectId: inboxProject?.id || null,
    projects,
    isMobile,
    autoFocusTitle: autoFocusTitle ?? isFinePointer,

    isPending,
    hasContent,
    errors: form.formState.errors,

    nlpMatch,
    dismissedMatchText,
    setDismissedMatchText,

    onSubmit,
    onKeyDown,

    showDeleteDialog,
    setShowDeleteDialog,
    onDeleteRequest,
    onConfirmDelete,
    deleteTitle,
    deleteDescription,
  };
}
