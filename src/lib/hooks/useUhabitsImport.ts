"use client";

import { useState } from "react";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import {
  parseUhabitsFile,
  partitionAgainstExisting,
  type ImportedHabit,
  toCreateHabitInput,
  type UhabitsRawSource,
} from "@/lib/import/uhabits";
import { persistImportSource } from "@/lib/mutations/importSource";
import {
  classifyUhabitsError,
  SAVE_ERROR_MESSAGE,
} from "@/lib/import/uhabitsErrors";
import type { HabitEntry } from "@/lib/types/habit";
import { notify } from "@/lib/notify";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { habitMutations } from "@/lib/mutations/habit";
import { useQueryClient } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { mockStore } from "@/lib/mock/mock-store";
import type { ImportProgress } from "@/lib/import/progress";
import { randomUuid } from "@/lib/utils/uuid";

const ENTRY_CHUNK_SIZE = 500;

export function useUhabitsImport() {
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const { trigger } = useHaptic();
  const queryClient = useQueryClient();

  const importUhabits = async (
    file: File,
    options?: { onProgress?: (progress: ImportProgress) => void },
  ) => {
    if (!file) return;

    const reportProgress = (next: ImportProgress) => {
      setProgress(next);
      options?.onProgress?.(next);
    };

    setIsImporting(true);
    setProgress(null);
    trigger("toggle");
    const loadingToastId = notify.loading(`Parsing ${file.name}...`);

    const reportImportFailure = (err: unknown, message: string) => {
      void recordDiagnosticError(err);
      notify.error(message, { id: loadingToastId });
      trigger("thud");
      return false;
    };

    try {
      let habits: ImportedHabit[];
      let entries: HabitEntry[];
      let source: UhabitsRawSource;
      reportProgress({ phase: "Parsing import file" });
      try {
        ({ habits, entries, source } = await parseUhabitsFile(file));
      } catch (err) {
        return reportImportFailure(err, classifyUhabitsError(err));
      }

      if (habits.length === 0) {
        notify.error("No compatible habits found in the database", {
          id: loadingToastId,
        });
        return;
      }

      const isGuest =
        typeof window !== "undefined" &&
        localStorage.getItem("kanso_guest_mode") === "true";

      void persistImportSource(
        { source_app: "uhabits", file_name: file.name, raw: source },
        { isGuest },
      ).catch((err) => recordDiagnosticError(err));

      let habitsToImport = habits;
      let skippedNames: string[] = [];
      let nextSortOrder = 0;
      if (!isGuest) {
        const existing = await getDataAdapter().habits.listHabits({
          includeArchived: true,
          ordered: false,
        });
        if (existing.length > 0) {
          ({ toImport: habitsToImport, skippedNames } =
            partitionAgainstExisting(habits, existing));
          nextSortOrder = Math.max(...existing.map((h) => h.sort_order)) + 1;
        }
      } else {
        ({ toImport: habitsToImport, skippedNames } = partitionAgainstExisting(
          habits,
          mockStore.getHabits(),
        ));
      }

      if (habitsToImport.length === 0) {
        notify.info(
          `All ${habits.length} habits already exist — nothing imported: ${skippedNames.join(", ")}`,
          { id: loadingToastId },
        );
        return true;
      }

      notify.loading(`Importing ${habitsToImport.length} habits...`, {
        id: loadingToastId,
      });

      const habitIdMap = new Map<string, string>();
      reportProgress({
        phase: "Importing habits",
        done: 0,
        total: habitsToImport.length,
      });

      for (const habit of habitsToImport) {
        const created = await habitMutations.create({
          ...toCreateHabitInput(habit),
          sort_order: isGuest ? undefined : nextSortOrder++,
        });
        habitIdMap.set(habit.id, created.id);
        reportProgress({
          phase: "Importing habits",
          done: habitIdMap.size,
          total: habitsToImport.length,
        });
      }

      if (entries.length > 0) {
        notify.loading(
          `Importing ${habits.length} habits and ${entries.length} history entries...`,
          { id: loadingToastId },
        );

        const remapped = entries
          .filter((e) => habitIdMap.has(e.habit_id))
          .map((e) => ({
            id: randomUuid(),
            habit_id: habitIdMap.get(e.habit_id)!,
            date: e.date,
            value: e.value,
            notes: e.notes ?? null,
            created_at: e.created_at,
          }));

        if (isGuest) {
          reportProgress({ phase: "Importing history entries" });
          mockStore.addHabitEntries(remapped);
        } else {
          const adapter = getDataAdapter();
          reportProgress({
            phase: "Importing history entries",
            done: 0,
            total: remapped.length,
          });
          for (let i = 0; i < remapped.length; i += ENTRY_CHUNK_SIZE) {
            const chunk = remapped.slice(i, i + ENTRY_CHUNK_SIZE);
            await adapter.habits.insertHabitEntries(chunk);
            reportProgress({
              phase: "Importing history entries",
              done: Math.min(i + chunk.length, remapped.length),
              total: remapped.length,
            });
          }
        }
      }

      await queryClient.invalidateQueries({ queryKey: ["habits"] });

      const skippedMsg =
        skippedNames.length > 0
          ? `. Already existed, skipped: ${skippedNames.join(", ")}`
          : "";
      notify.success(
        `Imported ${habitsToImport.length} habits with ${entries.length} history entries${skippedMsg}`,
        { id: loadingToastId },
      );
      trigger("success");
      return true;
    } catch (err) {
      return reportImportFailure(err, SAVE_ERROR_MESSAGE);
    } finally {
      setIsImporting(false);
      setProgress(null);
    }
  };

  return { importUhabits, isImporting, progress };
}
