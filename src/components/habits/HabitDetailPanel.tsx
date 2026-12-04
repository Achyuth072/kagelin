"use client";

import { useState, useEffect, useCallback, startTransition } from "react";
import { X } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreateHabitSchema, type CreateHabitInput } from "@/lib/schemas/habit";
import { REMINDER_EVERY_DAY, type Habit } from "@/lib/types/habit";
import {
  useUpdateHabit,
  useArchiveHabit,
  useDeleteHabit,
} from "@/lib/hooks/useHabitMutations";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useIsAnyModalOpen } from "@/lib/hooks/useIsAnyModalOpen";
import { SheetTabToggle, type SheetTab } from "@/components/ui/SheetTabToggle";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import { UNREADABLE_LABEL } from "@/components/encryption/ReadableText";
import { omitUntouchedUnreadable } from "@/lib/crypto/unreadable";
import { HabitView } from "./HabitView";
import { HabitInsightsPanel } from "./HabitInsightsPanel";

interface HabitDetailPanelProps {
  habit: Habit | null;
  onClose?: () => void;
  initialTab?: SheetTab;
}

function HabitDetailPanelInner({
  habit,
  onClose,
  initialTab = "insights",
}: {
  habit: Habit;
  onClose?: () => void;
  initialTab?: SheetTab;
}) {
  const [tab, setTab] = useState<SheetTab>(initialTab);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const { trigger: triggerHaptic } = useHaptic();
  const isAnyModalOpen = useIsAnyModalOpen();
  const updateMutation = useUpdateHabit();
  const archiveMutation = useArchiveHabit();
  const deleteMutation = useDeleteHabit();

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
    defaultValues: {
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
    },
  });

  useEffect(() => {
    reset({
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
    });
    void triggerValidation();
  }, [habit, reset, triggerValidation]);

  const name = useWatch({ control, name: "name" });
  const description = useWatch({ control, name: "description" }) || "";
  const color = useWatch({ control, name: "color" }) || "#4B6CB7";
  const icon = useWatch({ control, name: "icon" }) || "Flame";
  const habitType = useWatch({ control, name: "habit_type" }) ?? "boolean";
  const frequencyCount = useWatch({ control, name: "frequency_count" }) ?? 1;
  const frequencyPeriod =
    useWatch({ control, name: "frequency_period" }) ?? "day";
  const frequencyDays = useWatch({ control, name: "frequency_days" }) as
    number | undefined;
  const targetValue = useWatch({ control, name: "target_value" });
  const targetType = useWatch({ control, name: "target_type" }) ?? "at_least";
  const unit = useWatch({ control, name: "unit" }) || "";
  const question = useWatch({ control, name: "question" }) || "";
  const reminderTime = useWatch({ control, name: "reminder_time" });
  const reminderDays =
    useWatch({ control, name: "reminder_days" }) ?? REMINDER_EVERY_DAY;

  const onFormSubmit = useCallback(
    (data: CreateHabitInput) => {
      triggerHaptic("thud");
      updateMutation.mutate(
        omitUntouchedUnreadable(habit, {
          name: data.name,
          description: data.description,
          color: data.color,
          icon: data.icon,
          start_date:
            data.start_date instanceof Date
              ? data.start_date.toISOString().split("T")[0]
              : data.start_date,
          habit_type: data.habit_type,
          frequency_count: data.frequency_count,
          frequency_days: data.frequency_days,
          frequency_period: data.frequency_period,
          target_type: data.target_type,
          target_value: data.target_value ?? null,
          unit: data.unit,
          question: data.question,
          reminder_time: data.reminder_time,
          reminder_days: data.reminder_days,
          id: habit.id,
        }),
      );
    },
    [habit, updateMutation, triggerHaptic],
  );

  const handleArchive = useCallback(() => {
    onClose?.();
    archiveMutation.mutate(habit.id);
  }, [habit.id, onClose, archiveMutation]);

  const handleDelete = useCallback(() => {
    setShowDeleteDialog(true);
  }, []);

  const handleConfirmDelete = useCallback(() => {
    setShowDeleteDialog(false);
    onClose?.();
    deleteMutation.mutate(habit.id);
  }, [habit.id, onClose, deleteMutation]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleSubmit(onFormSubmit)();
      }
    },
    [handleSubmit, onFormSubmit],
  );

  return (
    <div
      className="flex flex-col h-full bg-card text-card-foreground"
      onKeyDown={handleKeyDown}
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-border/80">
        <SheetTabToggle
          value={tab}
          onValueChange={(next) => startTransition(() => setTab(next))}
          insightsLabel="Insights"
        />
        {onClose && (
          <button
            type="button"
            disabled={isAnyModalOpen}
            onClick={() => {
              if (isAnyModalOpen) return;
              triggerHaptic("tick");
              onClose();
            }}
            className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground bg-secondary hover:bg-secondary/80 border border-border/80 transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none shrink-0"
            aria-label="Close habit details"
          >
            <X className="h-5 w-5 opacity-80" strokeWidth={2.25} />
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {tab === "insights" ? (
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide">
            <HabitInsightsPanel habit={habit} />
          </div>
        ) : (
          <HabitView
            mode="edit"
            layout="panel"
            name={name}
            setName={(v) => setValue("name", v, { shouldValidate: true })}
            description={description}
            setDescription={(v) =>
              setValue("description", v, { shouldValidate: true })
            }
            color={color}
            setColor={(v) => setValue("color", v, { shouldValidate: true })}
            icon={icon}
            setIcon={(v) => setValue("icon", v, { shouldValidate: true })}
            habitType={habitType}
            setHabitType={(v) =>
              setValue("habit_type", v, { shouldValidate: true })
            }
            frequencyCount={frequencyCount}
            setFrequencyCount={(v) =>
              setValue("frequency_count", v, { shouldValidate: true })
            }
            frequencyPeriod={frequencyPeriod}
            setFrequencyPeriod={(v) => {
              setValue("frequency_period", v ?? undefined, {
                shouldValidate: true,
              });
              setValue("frequency_days", undefined);
            }}
            frequencyDays={frequencyDays}
            setFrequencyDays={(v) => {
              setValue("frequency_days", v, { shouldValidate: true });
              if (v !== undefined) setValue("frequency_period", undefined);
            }}
            targetValue={targetValue}
            setTargetValue={(v) =>
              setValue("target_value", v, { shouldValidate: true })
            }
            targetType={targetType}
            setTargetType={(v) =>
              setValue("target_type", v, { shouldValidate: true })
            }
            unit={unit}
            setUnit={(v) => setValue("unit", v, { shouldValidate: true })}
            question={question}
            setQuestion={(v) =>
              setValue("question", v, { shouldValidate: true })
            }
            reminderTime={reminderTime}
            setReminderTime={(v) =>
              setValue("reminder_time", v, { shouldValidate: true })
            }
            reminderDays={reminderDays}
            setReminderDays={(v) =>
              setValue("reminder_days", v, { shouldValidate: true })
            }
            hasContent={isValid}
            isPending={updateMutation.isPending}
            onSubmit={handleSubmit(onFormSubmit)}
            onKeyDown={handleKeyDown}
            errors={errors}
            habitId={habit.id}
            onArchive={handleArchive}
            onDelete={handleDelete}
          />
        )}
      </div>

      <DeleteConfirmationDialog
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Habit"
        description={`Are you sure you want to delete "${habit.name ?? UNREADABLE_LABEL}"? This will also delete all completion history.`}
      />
    </div>
  );
}

export function HabitDetailPanel({
  habit,
  onClose,
  initialTab = "insights",
}: HabitDetailPanelProps) {
  if (!habit) {
    return null;
  }

  return (
    <HabitDetailPanelInner
      key={habit.id}
      habit={habit}
      onClose={onClose}
      initialTab={initialTab}
    />
  );
}
