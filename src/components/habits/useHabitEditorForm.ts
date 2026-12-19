"use client";

import { useState, useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreateHabitSchema, type CreateHabitInput } from "@/lib/schemas/habit";
import { REMINDER_EVERY_DAY, type Habit } from "@/lib/types/habit";
import { isTimeUnit } from "@/lib/utils/habit-focus";
import {
  useCreateHabit,
  useUpdateHabit,
  useArchiveHabit,
  useDeleteHabit,
} from "@/lib/hooks/useHabitMutations";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useOptionalAuth } from "@/components/AuthProvider";
import { parseHabitInput, type HabitNlpTokenKind } from "@/lib/utils/nlp-habit";
import { omitUntouchedUnreadable } from "@/lib/crypto/unreadable";

function habitToFormValues(habit?: Habit | null): CreateHabitInput {
  if (!habit) {
    return {
      name: "",
      description: "",
      color: "#4B6CB7",
      icon: "Flame",
      start_date: undefined,
      habit_type: "boolean",
      frequency_count: 1,
      frequency_days: undefined,
      frequency_period: "day",
      target_type: "at_least",
      target_value: undefined,
      unit: "",
      question: "",
      reminder_time: null,
      reminder_days: REMINDER_EVERY_DAY,
      show_on_calendar: false,
      allow_focus_timer: false,
      default_duration_minutes: null,
    };
  }

  return {
    name: habit.name ?? "",
    description: habit.description || "",
    color: habit.color,
    icon: habit.icon || "Flame",
    start_date: habit.start_date ?? undefined,
    habit_type: habit.habit_type ?? "boolean",
    frequency_count: habit.frequency_count ?? 1,
    frequency_days: habit.frequency_days ?? undefined,
    frequency_period: habit.frequency_period ?? "day",
    target_type: habit.target_type ?? "at_least",
    target_value: habit.target_value ?? undefined,
    unit: habit.unit ?? "",
    question: habit.question ?? "",
    reminder_time: habit.reminder_time ?? null,
    reminder_days: habit.reminder_days ?? REMINDER_EVERY_DAY,
    show_on_calendar: habit.show_on_calendar ?? false,
    allow_focus_timer: habit.allow_focus_timer ?? false,
    default_duration_minutes: habit.default_duration_minutes ?? null,
  };
}

interface UseHabitEditorFormOptions {
  habit: Habit | null | undefined;
  /** When false (e.g., closed modal), skip resetting the form on prop changes. */
  isActive?: boolean;
  /** Invoked on archive, delete confirmation, and (when closeOnSubmit is true) submit. */
  onClose?: () => void;
  closeOnSubmit?: boolean;
}

export function useHabitEditorForm({
  habit,
  isActive = true,
  onClose,
  closeOnSubmit = false,
}: UseHabitEditorFormOptions) {
  const { trigger: triggerHaptic } = useHaptic();
  const auth = useOptionalAuth();
  const isGuestMode = auth?.isGuestMode ?? false;
  const createMutation = useCreateHabit();
  const updateMutation = useUpdateHabit();
  const archiveMutation = useArchiveHabit();
  const deleteMutation = useDeleteHabit();

  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [dismissedTokenKeys, setDismissedTokenKeys] = useState<string[]>([]);
  const [manualFrequency, setManualFrequency] = useState(false);
  const [manualTarget, setManualTarget] = useState(false);
  const [manualReminder, setManualReminder] = useState(false);
  const [focusTouched, setFocusTouched] = useState(false);

  const {
    handleSubmit,
    setValue,
    control,
    reset,
    trigger: triggerValidation,
    formState: { errors, isValid },
  } = useForm<CreateHabitInput>({
    resolver: zodResolver(CreateHabitSchema),
    mode: "onChange",
    defaultValues: habitToFormValues(habit),
  });

  useEffect(() => {
    if (!isActive) return;
    setFocusTouched(false);
    setDismissedTokenKeys([]);
    setManualFrequency(false);
    setManualTarget(false);
    setManualReminder(false);
    reset(habitToFormValues(habit));
    if (habit) {
      void triggerValidation();
    }
  }, [isActive, habit, reset, triggerValidation]);

  const name = useWatch({ control, name: "name" });
  const description = useWatch({ control, name: "description" }) || "";
  const color = useWatch({ control, name: "color" }) || "#4B6CB7";
  const icon = useWatch({ control, name: "icon" }) || "Flame";
  const habitType = useWatch({ control, name: "habit_type" }) ?? "boolean";
  const frequencyCount = useWatch({ control, name: "frequency_count" }) ?? 1;
  const watchedPeriod = useWatch({ control, name: "frequency_period" });
  const frequencyDays = useWatch({ control, name: "frequency_days" }) as
    number | undefined;
  const frequencyPeriod =
    watchedPeriod ?? (frequencyDays !== undefined ? undefined : "day");
  const targetValue = useWatch({ control, name: "target_value" });
  const targetType = useWatch({ control, name: "target_type" }) ?? "at_least";
  const unit = useWatch({ control, name: "unit" }) || "";
  const question = useWatch({ control, name: "question" }) || "";
  const reminderTime = useWatch({ control, name: "reminder_time" });
  const reminderDays =
    useWatch({ control, name: "reminder_days" }) ?? REMINDER_EVERY_DAY;
  const showOnCalendar =
    useWatch({ control, name: "show_on_calendar" }) ?? false;
  const allowFocusTimer =
    useWatch({ control, name: "allow_focus_timer" }) ?? false;
  const defaultDurationMinutes =
    useWatch({ control, name: "default_duration_minutes" }) ?? null;

  const suppressedKinds: HabitNlpTokenKind[] = [
    ...(manualFrequency ? (["frequency"] as const) : []),
    ...(manualTarget ? (["target"] as const) : []),
    ...(manualReminder ? (["reminder", "reminder_days"] as const) : []),
  ];

  const parsedNlp = !habit
    ? parseHabitInput(name ?? "", {
        dismissedKeys: dismissedTokenKeys,
        suppressedKinds,
        isGuestMode,
      })
    : null;

  const nlpTokens = parsedNlp?.tokens ?? [];

  const handleDismissNlpToken = (key: string) => {
    setDismissedTokenKeys((prev) =>
      prev.includes(key) ? prev : [...prev, key],
    );
  };

  const onFormSubmit = (data: CreateHabitInput) => {
    triggerHaptic("thud");

    const parsed = !habit
      ? parseHabitInput(data.name, {
          dismissedKeys: dismissedTokenKeys,
          suppressedKinds,
          isGuestMode,
        })
      : null;

    const applyNlpFreq =
      parsed &&
      !manualFrequency &&
      (parsed.frequency_count !== undefined ||
        parsed.frequency_period !== undefined ||
        parsed.frequency_days !== undefined);
    const applyNlpTarget =
      parsed && !manualTarget && parsed.habit_type === "measurable";
    const applyNlpReminderTime =
      parsed && !manualReminder && parsed.reminder_time !== undefined;
    const applyNlpReminderDays =
      parsed && !manualReminder && parsed.reminder_days !== undefined;
    const applyNlpFocus =
      parsed &&
      !manualTarget &&
      !focusTouched &&
      parsed.allow_focus_timer === true;

    const formattedData = {
      name: parsed ? parsed.name : data.name,
      description: data.description,
      color: data.color,
      icon: data.icon,
      start_date:
        data.start_date instanceof Date
          ? data.start_date.toISOString().split("T")[0]
          : data.start_date,
      habit_type: applyNlpTarget ? "measurable" : data.habit_type,
      frequency_count: applyNlpFreq
        ? parsed.frequency_count
        : data.frequency_count,
      frequency_days: applyNlpFreq
        ? parsed.frequency_days
        : data.frequency_days,
      frequency_period: applyNlpFreq
        ? parsed.frequency_period
        : data.frequency_period,
      target_type: applyNlpTarget ? parsed.target_type : data.target_type,
      target_value: applyNlpTarget ? parsed.target_value : data.target_value,
      unit: applyNlpTarget ? parsed.unit : data.unit,
      question: data.question,
      reminder_time: applyNlpReminderTime
        ? parsed.reminder_time
        : data.reminder_time,
      reminder_days: applyNlpReminderDays
        ? parsed.reminder_days
        : data.reminder_days,
      show_on_calendar: data.show_on_calendar ?? false,
      allow_focus_timer: applyNlpFocus
        ? true
        : (data.allow_focus_timer ?? false),
      default_duration_minutes: data.default_duration_minutes ?? null,
    };

    if (habit) {
      updateMutation.mutate(
        omitUntouchedUnreadable(habit, {
          ...formattedData,
          // undefined would leave the stored target untouched.
          target_value: data.target_value ?? null,
          id: habit.id,
        }),
      );
    } else {
      createMutation.mutate(formattedData);
    }

    if (closeOnSubmit) {
      onClose?.();
    }
  };

  const handleArchive = () => {
    if (!habit) return;
    onClose?.();
    archiveMutation.mutate(habit.id);
  };

  const handleDelete = () => {
    if (!habit) return;
    setShowDeleteDialog(true);
  };

  const handleConfirmDelete = () => {
    if (!habit) return;
    setShowDeleteDialog(false);
    onClose?.();
    deleteMutation.mutate(habit.id);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSubmit(onFormSubmit)();
    }
  };

  const maybeAutoEnableFocus = (
    nextTargetType: CreateHabitInput["target_type"],
    nextUnit: string | undefined,
  ) => {
    if (
      !habit &&
      !focusTouched &&
      nextTargetType !== "at_most" &&
      isTimeUnit(nextUnit)
    ) {
      setValue("allow_focus_timer", true, { shouldValidate: true });
    }
  };

  const habitViewProps = {
    name,
    setName: (v: string) => setValue("name", v, { shouldValidate: true }),
    description,
    setDescription: (v: string) =>
      setValue("description", v, { shouldValidate: true }),
    color,
    setColor: (v: string) => setValue("color", v, { shouldValidate: true }),
    icon,
    setIcon: (v: string) => setValue("icon", v, { shouldValidate: true }),
    habitType,
    setHabitType: (v: CreateHabitInput["habit_type"]) => {
      setManualTarget(true);
      setValue("habit_type", v, { shouldValidate: true });
    },
    frequencyCount,
    setFrequencyCount: (v: number) => {
      setManualFrequency(true);
      setValue("frequency_count", v, { shouldValidate: true });
    },
    frequencyPeriod,
    setFrequencyPeriod: (v: CreateHabitInput["frequency_period"] | null) => {
      setManualFrequency(true);
      setValue("frequency_period", v ?? undefined, { shouldValidate: true });
      setValue("frequency_days", undefined);
    },
    frequencyDays,
    setFrequencyDays: (v: number | undefined) => {
      setManualFrequency(true);
      setValue("frequency_days", v, { shouldValidate: true });
      if (v !== undefined) setValue("frequency_period", undefined);
    },
    targetValue,
    setTargetValue: (v: number | undefined) => {
      setManualTarget(true);
      setValue("target_value", v, { shouldValidate: true });
    },
    targetType,
    setTargetType: (v: CreateHabitInput["target_type"]) => {
      setManualTarget(true);
      setValue("target_type", v, { shouldValidate: true });
      maybeAutoEnableFocus(v, unit);
    },
    unit,
    setUnit: (v: string) => {
      setManualTarget(true);
      setValue("unit", v, { shouldValidate: true });
      maybeAutoEnableFocus(targetType, v);
    },
    question,
    setQuestion: (v: string) =>
      setValue("question", v, { shouldValidate: true }),
    reminderTime,
    setReminderTime: (v: string | null) => {
      setManualReminder(true);
      setValue("reminder_time", v, { shouldValidate: true });
    },
    reminderDays,
    setReminderDays: (v: number) => {
      setManualReminder(true);
      setValue("reminder_days", v, { shouldValidate: true });
    },
    showOnCalendar,
    setShowOnCalendar: (v: boolean) => {
      setValue("show_on_calendar", v, { shouldValidate: true });
      if (!habit && !focusTouched && v) {
        setValue("allow_focus_timer", true, { shouldValidate: true });
      }
    },
    allowFocusTimer,
    setAllowFocusTimer: (v: boolean) => {
      setFocusTouched(true);
      setValue("allow_focus_timer", v, { shouldValidate: true });
    },
    defaultDurationMinutes,
    setDefaultDurationMinutes: (v: number | null) =>
      setValue("default_duration_minutes", v, { shouldValidate: true }),
    hasContent: isValid,
    isPending: createMutation.isPending || updateMutation.isPending,
    onSubmit: handleSubmit(onFormSubmit),
    onKeyDown: handleKeyDown,
    errors,
    nlpTokens,
    onDismissNlpToken: handleDismissNlpToken,
  };

  return {
    habitViewProps,
    handleArchive,
    handleDelete,
    handleConfirmDelete,
    handleKeyDown,
    showDeleteDialog,
    setShowDeleteDialog,
  };
}
